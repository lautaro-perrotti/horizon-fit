import test from 'node:test';
import assert from 'node:assert/strict';
import { testing } from '../src/core/automations.js';

const baseState = () => ({
  contacts: [{ id: 'contact-1', tenantId: 'tenant-a', name: 'Ana', tags: [] }],
  customers: [{ id: 'customer-1', tenantId: 'tenant-a', contactIds: ['contact-1'], displayName: 'Ana', firstName: 'Ana', tags: [], leadIds: [], preferences: [] }],
  conversations: [{ id: 'conversation-1', tenantId: 'tenant-a', contactId: 'contact-1', channel: 'simulator', assistantEnabled: true, humanState: 'assistant', status: 'open', assignedTo: null }],
  leads: [], opportunities: [], tasks: [], notes: [], alerts: [], crmEvents: [], orderFixtures: [],
  automations: [], automationExecutions: [], automationJobs: [], messageTemplates: [], automationDeliveries: [],
});

test('normalizes default rules and templates without duplicating them', () => {
  const state = baseState();
  testing.ensureAutomationState(state);
  testing.ensureAutomationState(state);
  assert.ok(state.automations.length >= 5);
  assert.ok(state.messageTemplates.length >= 3);
  assert.equal(new Set(state.automations.map((item) => item.id)).size, state.automations.length);
});

test('matches event types and structured conditions', () => {
  const state = baseState();
  testing.ensureAutomationState(state);
  const rule = testing.createAutomation(state, { tenantId: 'tenant-a', name: 'Etapa calificada', status: 'active', trigger: { type: 'opportunity.stage_changed' }, conditions: [{ field: 'event.to', operator: 'equals', value: 'qualified' }], actions: [] });
  const event = { id: 'event-1', tenantId: 'tenant-a', type: 'opportunity.stage_changed', to: 'qualified', payload: { to: 'qualified' }, automationDepth: 0 };
  assert.equal(testing.matchesAutomation(rule, state, event), true);
  event.payload.to = 'lost';
  assert.equal(testing.matchesAutomation(rule, state, event), false);
});

test('executes actions once per rule and event', () => {
  const state = baseState();
  testing.ensureAutomationState(state);
  const rule = testing.createAutomation(state, { tenantId: 'tenant-a', name: 'Crear seguimiento', status: 'active', trigger: { type: 'customer.activity_recorded' }, actions: [{ type: 'create_task', title: 'Revisar consulta', taskType: 'request_follow_up' }] });
  const event = testing.appendAutomationEvent(state, 'customer.activity_recorded', { conversationId: 'conversation-1', customerId: 'customer-1' }, { tenantId: 'tenant-a', entityType: 'customer', entityId: 'customer-1' });
  const first = testing.processAutomationEvents(state, { tenantId: 'tenant-a' });
  const second = testing.processAutomationEvents(state, { tenantId: 'tenant-a' });
  assert.equal(first.length, 1);
  assert.equal(second.length, 1);
  assert.equal(state.tasks.length, 1);
  assert.equal(state.automationExecutions.length, 1);
  assert.equal(state.automationExecutions[0].status, 'completed');
  assert.equal(state.automationExecutions[0].eventId, event.id);
  assert.equal(rule.status, 'active');
});

test('applies handoff, alert and operator assignment actions', () => {
  const state = baseState();
  const rule = { id: 'rule-handoff', tenantId: 'tenant-a', status: 'active', trigger: { type: 'conversation.handoff_requested' }, conditions: [], actions: [{ type: 'request_human' }, { type: 'assign_operator', operatorId: 'operator-1' }, { type: 'create_alert', title: 'Revisar conversación', message: 'Atención pendiente.' }] };
  state.automations.push(rule);
  const event = testing.appendAutomationEvent(state, 'conversation.handoff_requested', { conversationId: 'conversation-1', customerId: 'customer-1' }, { tenantId: 'tenant-a', entityType: 'conversation', entityId: 'conversation-1' });
  const executions = testing.processAutomationEvents(state, { tenantId: 'tenant-a' });
  assert.equal(executions[0].status, 'completed');
  assert.equal(state.conversations[0].humanState, 'pending');
  assert.equal(state.conversations[0].assignedTo, 'operator-1');
  assert.equal(state.alerts.length, 1);
  assert.equal(executions[0].eventId, event.id);
});

test('renders templates and fails closed for missing variables', () => {
  const state = baseState();
  const rule = { id: 'rule-template', tenantId: 'tenant-a', status: 'active', trigger: { type: 'order.status_changed' }, conditions: [], actions: [{ type: 'send_template', templateId: 'template_order_status' }] };
  state.automations.push(rule);
  state.messageTemplates.push({ id: 'template_order_status', tenantId: 'tenant-a', name: 'Estado', channel: 'simulator', category: 'order', content: 'Hola {{customer.first_name}}. Pedido {{order.number}}: {{order.status}}.', variables: ['customer.first_name', 'order.number', 'order.status'], status: 'active', version: 1 });
  testing.ensureAutomationState(state);
  const event = testing.appendAutomationEvent(state, 'order.status_changed', { conversationId: 'conversation-1', customerId: 'customer-1', orderId: 'missing-order' }, { tenantId: 'tenant-a' });
  const executions = testing.processAutomationEvents(state, { tenantId: 'tenant-a' });
  assert.equal(executions.at(-1).status, 'failed');
  assert.match(executions.at(-1).error, /template_variables_missing/);
  assert.equal(state.automationDeliveries?.length || 0, 0);
  assert.ok(event.id);
});

test('schedules delayed rules and can cancel their job', () => {
  const state = baseState();
  const rule = { id: 'rule-delayed', tenantId: 'tenant-a', status: 'active', trigger: { type: 'task.created' }, conditions: [], actions: [{ type: 'create_alert', title: 'Recordatorio' }], delayMs: 60_000 };
  state.automations.push(rule);
  testing.ensureAutomationState(state);
  const event = testing.appendAutomationEvent(state, 'task.created', { taskId: 'task-1' }, { tenantId: 'tenant-a' });
  const execution = testing.processAutomationEvents(state, { tenantId: 'tenant-a' })[0];
  assert.equal(execution.status, 'scheduled');
  assert.equal(state.automationJobs.length, 1);
  assert.equal(testing.cancelAutomationJob(state, state.automationJobs[0].id, 'tenant-a').status, 'cancelled');
  assert.equal(event.tenantId, 'tenant-a');
});

test('respects automation depth and tenant isolation', () => {
  const state = baseState();
  state.automations.push({ id: 'rule-a', tenantId: 'tenant-a', status: 'active', trigger: { type: 'message.received' }, conditions: [], actions: [{ type: 'create_alert', title: 'A' }] });
  state.automations.push({ id: 'rule-b', tenantId: 'tenant-b', status: 'active', trigger: { type: 'message.received' }, conditions: [], actions: [{ type: 'create_alert', title: 'B' }] });
  testing.ensureAutomationState(state);
  testing.appendAutomationEvent(state, 'message.received', { conversationId: 'conversation-1' }, { tenantId: 'tenant-a', automationDepth: 4 });
  const event = testing.appendAutomationEvent(state, 'message.received', { conversationId: 'conversation-1' }, { tenantId: 'tenant-a' });
  const runs = testing.processAutomationEvents(state, { tenantId: 'tenant-a' });
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, 'completed');
  assert.equal(state.alerts.filter((item) => item.title === 'B').length, 0);
  assert.equal(event.tenantId, 'tenant-a');
});

test('metrics expose successful, failed and scheduled executions', () => {
  const state = baseState();
  testing.ensureAutomationState(state);
  const rule = testing.createAutomation(state, { tenantId: 'tenant-a', name: 'Métrica', status: 'active', trigger: { type: 'message.received' }, actions: [{ type: 'create_alert', title: 'Métrica' }] });
  testing.appendAutomationEvent(state, 'message.received', {}, { tenantId: 'tenant-a' });
  testing.processAutomationEvents(state, { tenantId: 'tenant-a' });
  const metrics = testing.automationMetrics(state, 'tenant-a');
  assert.ok(metrics.activeRules >= 1);
  assert.equal(metrics.executionsTotal, 1);
  assert.equal(metrics.successfulExecutions, 1);
  assert.ok(metrics.byRule[rule.id]);
});

test('deduplicates an externally supplied event id before execution', () => {
  const state = baseState();
  testing.ensureAutomationState(state);
  const rule = testing.createAutomation(state, { tenantId: 'tenant-a', name: 'Evento externo', status: 'active', trigger: { type: 'order.status_changed' }, actions: [{ type: 'create_alert', title: 'Una sola alerta' }] });
  const first = testing.appendAutomationEvent(state, 'order.status_changed', { orderId: 'order-1' }, { tenantId: 'tenant-a', eventId: 'external-1' });
  const second = testing.appendAutomationEvent(state, 'order.status_changed', { orderId: 'order-1' }, { tenantId: 'tenant-a', eventId: 'external-1' });
  testing.processAutomationEvents(state, { tenantId: 'tenant-a' });
  assert.equal(first.id, second.id);
  assert.equal(state.crmEvents.filter((item) => item.id === 'external-1').length, 1);
  assert.equal(state.automationExecutions.filter((item) => item.ruleId === rule.id).length, 1);
  assert.equal(state.alerts.filter((item) => item.title === 'Una sola alerta').length, 1);
});

test('does not reschedule a failed execution on every worker tick', () => {
  const state = baseState();
  testing.ensureAutomationState(state);
  state.automations.push({ id: 'rule-failing', tenantId: 'tenant-a', status: 'active', trigger: { type: 'order.status_changed' }, conditions: [], actions: [{ type: 'send_template', templateId: 'missing-template' }] });
  testing.appendAutomationEvent(state, 'order.status_changed', { conversationId: 'conversation-1', customerId: 'customer-1' }, { tenantId: 'tenant-a' });
  testing.processAutomationEvents(state, { tenantId: 'tenant-a' });
  testing.processAutomationEvents(state, { tenantId: 'tenant-a' });
  assert.equal(state.automationExecutions.filter((item) => item.ruleId === 'rule-failing').length, 1);
  assert.equal(state.automationExecutions.find((item) => item.ruleId === 'rule-failing').attempts, 1);
  assert.equal(state.automationJobs.filter((item) => item.ruleId === 'rule-failing').length, 1);
});

test('recovers a persisted scheduled job after a backend restart', () => {
  const state = baseState();
  testing.ensureAutomationState(state);
  state.automations.push({ id: 'rule-restart', tenantId: 'tenant-a', status: 'active', trigger: { type: 'task.created' }, conditions: [], actions: [{ type: 'create_alert', title: 'Recuperada' }], delayMs: 60_000 });
  const event = testing.appendAutomationEvent(state, 'task.created', { conversationId: 'conversation-1' }, { tenantId: 'tenant-a' });
  testing.processAutomationEvents(state, { tenantId: 'tenant-a' });
  const restartedState = JSON.parse(JSON.stringify(state));
  const job = restartedState.automationJobs[0];
  const completed = testing.runAutomationJobs(restartedState, { tenantId: 'tenant-a', nowAt: new Date(job.runAt).getTime() + 1 });
  assert.equal(completed[0].status, 'completed');
  assert.equal(restartedState.alerts.filter((item) => item.title === 'Recuperada').length, 1);
  assert.equal(restartedState.automationExecutions[0].eventId, event.id);
});
