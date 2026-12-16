import test from 'node:test';
import assert from 'node:assert/strict';
import { testing as workflows } from '../src/core/commerce-workflows.js';
import { testing as shipping } from '../src/core/shipping.js';
import { testing as automations } from '../src/core/automations.js';

function baseState() { return { conversations: [], contacts: [], customers: [], messages: [], leads: [], opportunities: [], tasks: [], alerts: [], notes: [], crmEvents: [], orderFixtures: [{ id: 'fixture_order_1001', tenantId: 'tenant-a', customerId: 'customer-a', total: 1000, status: 'processing' }], automations: [], automationExecutions: [], automationJobs: [], messageTemplates: [], automationDeliveries: [], shippingRules: [], shippingImports: [], shippingQuotes: [] }; }

test('runs all seven local commercial workflows without external sends', async () => {
  for (const workflow of workflows.workflowCatalog()) {
    const state = baseState();
    shipping.ensureShippingState(state);
    shipping.importShippingRules(state, { tenantId: 'tenant-a', rules: [{ id: 'pba', province: 'Buenos Aires', amount: 11450 }] });
    const result = await workflows.runCommerceWorkflow({ state, tenantId: 'tenant-a', workflowId: workflow.id, turn: async ({ text }) => ({ reply: `Respuesta local para ${text}`, conversationId: 'conv-local', assistantMessage: { toolCalls: [{ name: 'local_fixture', status: 'completed' }] } }), shippingQuote: (input) => shipping.calculateShippingQuote(state, input), automationCycle: () => [], appendEvent: (type, payload, options) => automations.appendAutomationEvent(state, type, payload, options) });
    assert.equal(result.status, 'completed');
    assert.equal(result.evidence.externalCalls, 0);
    assert.equal(result.evidence.messagesSent, 0);
    assert.ok(result.trace.length >= 1);
  }
});

test('workflow F is idempotent when the same event is appended twice', () => {
  const state = baseState();
  const first = automations.appendAutomationEvent(state, 'inventory.updated', { tenantId: 'tenant-a' }, { tenantId: 'tenant-a', eventId: 'same-event' });
  const second = automations.appendAutomationEvent(state, 'inventory.updated', { tenantId: 'tenant-a' }, { tenantId: 'tenant-a', eventId: 'same-event' });
  assert.equal(first.id, second.id);
  assert.equal(state.crmEvents.length, 1);
});
