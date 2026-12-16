import test from 'node:test';
import assert from 'node:assert/strict';
import { testing } from '../src/core/opportunities.js';

const baseState = () => ({
  customers: [{ id: 'customer-1', tenantId: 'tenant-a', contactIds: ['contact-1'], orderIds: [] }],
  contacts: [{ id: 'contact-1', tenantId: 'tenant-a', name: 'Ana' }],
  conversations: [{ id: 'conversation-1', tenantId: 'tenant-a', contactId: 'contact-1', channel: 'whatsapp' }],
  leads: [{ id: 'lead-1', tenantId: 'tenant-a', contactId: 'contact-1', conversationId: 'conversation-1', customerId: 'customer-1', channel: 'whatsapp', status: 'qualified', products: ['Calza Dynamic'], productRefs: [{ id: 'prod-1', variationId: 'var-1', name: 'Calza Dynamic', size: 'M', color: 'Negro' }], createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z' }],
  opportunities: [], tasks: [], crmEvents: [],
  orderFixtures: [{ id: 'order-1', tenantId: 'tenant-a', customerId: 'customer-1', number: 'FIXTURE-1', total: 100000, currency: 'ARS', authorized: true }],
});

test('normalizes a lead into a structured opportunity without duplicating it', () => {
  const state = baseState();
  testing.normalizeOpportunityState(state);
  testing.normalizeOpportunityState(state);
  assert.equal(state.opportunities.length, 1);
  assert.equal(state.opportunities[0].stage, 'qualified');
  assert.equal(state.opportunities[0].productRefs[0].productId, 'prod-1');
  assert.equal(state.leads[0].opportunityId, state.opportunities[0].id);
});

test('stage changes persist history and emit reusable events', () => {
  const state = baseState();
  testing.normalizeOpportunityState(state);
  const opportunity = state.opportunities[0];
  testing.updateOpportunity(state, opportunity.id, 'tenant-a', { stage: 'follow_up', priority: 'high', nextAction: 'Confirmar stock' });
  assert.equal(opportunity.stage, 'follow_up');
  assert.equal(opportunity.priority, 'high');
  assert.equal(opportunity.stageHistory.at(-1).stage, 'follow_up');
  assert.ok(state.crmEvents.some((event) => event.type === 'opportunity.stage_changed'));
});

test('conversion requires a verified order belonging to the same customer', () => {
  const state = baseState();
  testing.normalizeOpportunityState(state);
  const opportunity = state.opportunities[0];
  assert.equal(testing.convertOpportunity(state, opportunity.id, 'tenant-a', 'missing').error, 'verified_order_required');
  const result = testing.convertOpportunity(state, opportunity.id, 'tenant-a', 'order-1');
  assert.equal(result.ok, true);
  assert.equal(opportunity.conversion.kind, 'verified');
  assert.equal(opportunity.stage, 'converted');
  assert.ok(state.crmEvents.some((event) => event.type === 'opportunity.converted'));
});

test('tasks expose overdue state and emit completion events', () => {
  const state = baseState();
  const task = testing.createTask(state, { tenantId: 'tenant-a', customerId: 'customer-1', type: 'stock_check', title: 'Revisar talle M', dueAt: '2020-01-01T00:00:00.000Z' });
  assert.equal(testing.taskView(task).overdue, true);
  testing.syncOverdueTaskEvents(state);
  testing.syncOverdueTaskEvents(state);
  assert.equal(state.crmEvents.filter((event) => event.type === 'task.overdue').length, 1);
  testing.updateTask(state, task.id, 'tenant-a', { status: 'completed' });
  assert.equal(task.status, 'completed');
  assert.ok(state.crmEvents.some((event) => event.type === 'task.completed'));
});

test('commercial metrics are calculated from persisted opportunities and tasks', () => {
  const state = baseState();
  testing.normalizeOpportunityState(state);
  testing.createTask(state, { tenantId: 'tenant-a', opportunityId: state.opportunities[0].id, title: 'Llamar', dueAt: '2030-01-01T00:00:00.000Z' });
  const metrics = testing.getCommercialMetrics(state, 'tenant-a');
  assert.equal(metrics.openOpportunities, 1);
  assert.equal(metrics.pendingTasks, 1);
  assert.equal(metrics.byStage.qualified, 1);
  assert.equal(metrics.productsMostConsulted[0].name, 'Calza Dynamic');
});
