import test from 'node:test';
import assert from 'node:assert/strict';
import { testing } from '../src/core/crm.js';

function state() {
  return { contacts: [{ id: 'contact-1', tenantId: 'tenant-a', name: 'Ana Pérez', phone: '+54 9 11 3115-0999', identities: [{ channel: 'whatsapp', externalUserId: 'AR.123' }], tags: ['nuevo'], createdAt: '2026-12-15T10:00:00.000Z', lastInteractionAt: '2026-12-15T10:00:00.000Z' }], customers: [], conversations: [], messages: [], leads: [], notes: [], crmEvents: [], orderFixtures: [] };
}

test('CRM normalizes email and Argentine phone without losing native identities', () => {
  assert.equal(testing.normalizeEmail(' Ana.Perez@Ejemplo.COM '), 'ana.perez@ejemplo.com');
  assert.equal(testing.normalizePhone('+54 9 11 3115-0999'), '541131150999');
  const current = state(); testing.normalizeCustomerState(current);
  const customer = current.customers[0];
  assert.equal(customer.phones[0].value, '541131150999');
  assert.equal(customer.identities[0].externalUserId, 'AR.123');
});

test('identity resolver confirms exact matches and refuses ambiguous evidence', () => {
  const current = state(); testing.normalizeCustomerState(current);
  assert.equal(testing.resolveCustomer(current, { tenantId: 'tenant-a', phone: '+54 11 3115-0999' }).status, 'confirmed');
  current.customers.push({ ...current.customers[0], id: 'customer-other', contactIds: ['contact-other'], identities: [], phones: [{ value: '541131150999' }], emails: [] });
  assert.equal(testing.resolveCustomer(current, { tenantId: 'tenant-a', phone: '+54 11 3115-0999' }).status, 'ambiguous');
  assert.equal(testing.resolveCustomer(current, { tenantId: 'tenant-b', phone: '+54 11 3115-0999' }).status, 'insufficient');
});

test('name-only identity evidence remains probable and never auto-links', () => {
  const current = state();
  current.customers = [
    { id: 'customer-1', tenantId: 'tenant-a', displayName: 'Ana Pérez', contactIds: [], emails: [], phones: [], identities: [] },
  ];
  const result = testing.resolveCustomer(current, { tenantId: 'tenant-a', name: 'ana perez' });
  assert.equal(result.status, 'probable');
  assert.equal(result.customer, null);
  assert.equal(result.candidates[0].id, 'customer-1');
  assert.equal(current.customers[0].identities.length, 0);
});

test('linking and unlinking identities is traceable and tenant-safe', () => {
  const current = state(); testing.normalizeCustomerState(current); const customer = current.customers[0];
  testing.linkIdentity(current, customer.id, { channel: 'instagram', externalUserId: 'ig-77', evidence: { reason: 'verified' } });
  assert.equal(customer.identities.some((identity) => identity.channel === 'instagram'), true);
  assert.equal(current.crmEvents.at(-1).type, 'customer.identity_linked');
  testing.unlinkIdentity(current, customer.id, 'instagram', 'ig-77');
  assert.equal(customer.identities.some((identity) => identity.externalUserId === 'ig-77'), false);
  assert.equal(current.crmEvents.at(-1).type, 'customer.identity_unlinked');
});

test('captured commercial facts preserve declared provenance and do not authorize orders', () => {
  const current = state(); testing.normalizeCustomerState(current); const conversation = { id: 'conv-1', tenantId: 'tenant-a', contactId: 'contact-1' };
  const customer = testing.captureCommercialFacts(current, conversation, { id: 'msg-1', text: 'Busco una calza negra en talle M. Mi mail es ana@ejemplo.com', createdAt: '2026-12-15T11:00:00.000Z' });
  assert.equal(customer.emails[0].value, 'ana@ejemplo.com');
  assert.equal(customer.emails[0].status, 'declared');
  assert.ok(customer.preferences.includes('color:negro'));
  assert.ok(customer.preferences.includes('size:M'));
  assert.equal(customer.orderIds.length, 0);
  assert.ok(current.crmEvents.some((event) => event.type === 'customer.activity_recorded' && event.messageId === 'msg-1'));
});

test('customer view links conversations, leads, fixture orders and timeline', () => {
  const current = state(); current.conversations = [{ id: 'conv-1', tenantId: 'tenant-a', contactId: 'contact-1', status: 'open' }]; current.messages = [{ id: 'msg-1', tenantId: 'tenant-a', conversationId: 'conv-1', direction: 'inbound', text: 'Hola', createdAt: '2026-12-15T11:00:00.000Z' }]; current.leads = [{ id: 'lead-1', tenantId: 'tenant-a', contactId: 'contact-1', customerId: 'customer_contact-1', status: 'new', products: [] }]; current.orderFixtures = [{ id: 'order-1', tenantId: 'tenant-a', customerId: 'customer_contact-1', number: 'FIXTURE-1', status: 'processing', total: 1000 }]; testing.normalizeCustomerState(current);
  const view = testing.customerView(current, current.customers[0]);
  assert.equal(view.conversations.length, 1); assert.equal(view.leads.length, 1); assert.equal(view.orders.length, 1); assert.ok(view.timeline.some((event) => event.type === 'message.received'));
});
