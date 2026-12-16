import { normalizeCommercial, parseCommercialIntent } from './commercial-intent.js';

export const LEAD_PIPELINE = ['new', 'contacted', 'interested', 'qualified', 'follow_up', 'converted', 'lost'];

export function normalizeEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function normalizeName(value) {
  return String(value || '').trim().toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
}

export function normalizePhone(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('549') && digits.length >= 12) digits = `54${digits.slice(3)}`;
  if (digits.startsWith('54') && digits.length >= 12) return digits;
  if (digits.startsWith('0')) digits = digits.slice(1);
  return digits ? `54${digits}` : null;
}

function stableCustomerId(contactId) { return `customer_${contactId}`; }
function now() { return new Date().toISOString(); }

function sourceRecord(value, source, messageId = null, status = 'unverified') {
  return { value, source, status, messageId, observedAt: now() };
}

function uniqueRecords(records) {
  const seen = new Set();
  return records.filter((record) => {
    const key = `${record.type || ''}:${record.value}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function customerFromContact(contact) {
  const identities = (contact.identities || []).map((identity) => ({ ...identity, status: identity.status || 'observed', linkedAt: identity.linkedAt || null, evidence: identity.evidence || null }));
  if (contact.waId && !identities.some((identity) => identity.channel === 'whatsapp' && identity.externalUserId === contact.waId)) identities.push({ channel: 'whatsapp', externalUserId: contact.waId, displayName: contact.name || null, status: 'observed', linkedAt: null, evidence: null });
  const email = normalizeEmail(contact.email);
  const phone = normalizePhone(contact.phone || contact.waId);
  return {
    id: stableCustomerId(contact.id), tenantId: contact.tenantId, contactIds: [contact.id], displayName: contact.name || 'Sin nombre', firstName: contact.name?.split(/\s+/)[0] || '', lastName: contact.name?.split(/\s+/).slice(1).join(' ') || '',
    emails: email ? [sourceRecord(email, 'contact', null)] : [], phones: phone ? [sourceRecord(phone, 'contact', null)] : [], identities,
    wooCustomerId: contact.wooCustomerId || null, tags: [...new Set(contact.tags || [])], preferences: [], productsOfInterest: [], conversationIds: [], leadIds: [], orderIds: [], facts: [], createdAt: contact.createdAt || now(), lastInteractionAt: contact.lastInteractionAt || contact.createdAt || now(), source: 'contact_migrated', updatedAt: now(),
  };
}

export function ensureCustomer(state, contact) {
  state.customers ||= [];
  let customer = state.customers.find((item) => item.id === stableCustomerId(contact.id) && item.tenantId === contact.tenantId);
  if (!customer) { customer = customerFromContact(contact); state.customers.push(customer); }
  customer.contactIds = [...new Set([...(customer.contactIds || []), contact.id])];
  customer.tags = [...new Set([...(customer.tags || []), ...(contact.tags || [])])];
  if (contact.name && (!customer.displayName || customer.displayName === 'Sin nombre')) customer.displayName = contact.name;
  if (contact.lastInteractionAt && (!customer.lastInteractionAt || contact.lastInteractionAt > customer.lastInteractionAt)) customer.lastInteractionAt = contact.lastInteractionAt;
  return customer;
}

export function normalizeCustomerState(state) {
  state.customers ||= [];
  state.crmEvents ||= [];
  state.orderFixtures ||= [];
  for (const contact of state.contacts || []) ensureCustomer(state, contact);
  for (const customer of state.customers) {
    customer.contactIds ||= []; customer.emails ||= []; customer.phones ||= []; customer.identities ||= []; customer.tags ||= []; customer.preferences ||= []; customer.productsOfInterest ||= []; customer.conversationIds ||= []; customer.leadIds ||= []; customer.orderIds ||= []; customer.facts ||= [];
  }
  for (const lead of state.leads || []) {
    lead.status = LEAD_PIPELINE.includes(lead.status) ? lead.status : 'new';
    lead.products ||= []; lead.categories ||= []; lead.sizes ||= []; lead.colors ||= []; lead.notes ||= ''; lead.assignedTo ??= null;
    const customer = state.customers.find((item) => item.contactIds?.includes(lead.contactId) && item.tenantId === lead.tenantId);
    if (customer && !customer.leadIds.includes(lead.id)) customer.leadIds.push(lead.id);
  }
  return state;
}

export function resolveCustomer(state, input = {}) {
  const tenantId = input.tenantId;
  const customers = (state.customers || []).filter((customer) => customer.tenantId === tenantId);
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  const name = normalizeName(input.name);
  const native = input.externalUserId ? String(input.externalUserId) : '';
  const exact = customers.filter((customer) => input.customerId === customer.id || input.contactId && customer.contactIds?.includes(input.contactId) || email && customer.emails?.some((item) => item.value === email) || phone && customer.phones?.some((item) => item.value === phone) || input.channel && native && customer.identities?.some((item) => item.channel === input.channel && item.externalUserId === native));
  const evidence = { email, phone, name: name || null, channel: input.channel || null, externalUserId: native || null };
  if (exact.length === 1) return { status: 'confirmed', customer: exact[0], candidates: exact, evidence };
  if (exact.length > 1) return { status: 'ambiguous', customer: null, candidates: exact, evidence };
  const probable = name ? customers.filter((customer) => normalizeName(customer.displayName) === name) : [];
  if (probable.length === 1) return { status: 'probable', customer: null, candidates: probable, evidence: { ...evidence, reason: 'name_only' } };
  if (probable.length > 1) return { status: 'ambiguous', customer: null, candidates: probable, evidence: { ...evidence, reason: 'ambiguous_name' } };
  return { status: 'insufficient', customer: null, candidates: [], evidence };
}

export function linkIdentity(state, customerId, identity, actor = 'dashboard') {
  const customer = state.customers.find((item) => item.id === customerId);
  if (!customer) throw new Error('customer_not_found');
  const externalUserId = String(identity.externalUserId || '').trim();
  if (!identity.channel || !externalUserId) throw new Error('identity_required');
  const other = state.customers.find((item) => item.tenantId === customer.tenantId && item.id !== customer.id && item.identities?.some((entry) => entry.channel === identity.channel && entry.externalUserId === externalUserId));
  if (other) throw new Error('identity_already_linked');
  const entry = { channel: identity.channel, externalUserId, status: 'confirmed', linkedAt: now(), evidence: identity.evidence || { actor } };
  customer.identities = [...(customer.identities || []).filter((item) => !(item.channel === entry.channel && item.externalUserId === entry.externalUserId)), entry];
  state.crmEvents.push({ id: `crm_${Date.now()}_${customer.id}`, type: 'customer.identity_linked', tenantId: customer.tenantId, customerId, actor, payload: entry, createdAt: now() });
  return customer;
}

export function unlinkIdentity(state, customerId, channel, externalUserId, actor = 'dashboard') {
  const customer = state.customers.find((item) => item.id === customerId);
  if (!customer) throw new Error('customer_not_found');
  customer.identities = (customer.identities || []).filter((item) => !(item.channel === channel && item.externalUserId === externalUserId));
  state.crmEvents.push({ id: `crm_${Date.now()}_${customer.id}`, type: 'customer.identity_unlinked', tenantId: customer.tenantId, customerId, actor, payload: { channel, externalUserId }, createdAt: now() });
  return customer;
}

export function captureCommercialFacts(state, conversation, message) {
  const contact = state.contacts.find((item) => item.id === conversation.contactId && item.tenantId === conversation.tenantId);
  if (!contact) return null;
  const customer = ensureCustomer(state, contact);
  const text = String(message.text || '');
  const email = text.match(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/)?.[0];
  const phone = text.match(/(?:\+?54|0)\s*9?\s*\d[\d\s().-]{7,}/)?.[0];
  if (email) customer.emails = uniqueRecords([...(customer.emails || []), sourceRecord(normalizeEmail(email), 'customer_declared', message.id, 'declared')]);
  if (phone) customer.phones = uniqueRecords([...(customer.phones || []), sourceRecord(normalizePhone(phone), 'customer_declared', message.id, 'declared')]);
  const intent = parseCommercialIntent(text);
  const facts = [];
  if (intent.category) { customer.productsOfInterest = [...new Set([...(customer.productsOfInterest || []), intent.category])]; facts.push({ field: 'category', value: intent.category }); }
  if (intent.color) { customer.preferences = [...new Set([...(customer.preferences || []), `color:${intent.color}`])]; facts.push({ field: 'color', value: intent.color }); }
  if (intent.size) { customer.preferences = [...new Set([...(customer.preferences || []), `size:${intent.size}`])]; facts.push({ field: 'size', value: intent.size }); }
  for (const [key, value] of Object.entries(intent.preferences || {})) { customer.preferences = [...new Set([...(customer.preferences || []), `${key}:${value}`])]; facts.push({ field: key, value }); }
  customer.facts = [...(customer.facts || []), ...facts.map((fact) => ({ ...fact, source: 'customer_message', status: 'declared', messageId: message.id, createdAt: now() }))].slice(-100);
  customer.lastInteractionAt = message.createdAt || now();
  if (!customer.conversationIds.includes(conversation.id)) customer.conversationIds.push(conversation.id);
  state.crmEvents ||= [];
  state.crmEvents.push({
    id: `crm_${Date.now()}_${customer.id}_${message.id}`,
    type: 'customer.activity_recorded',
    tenantId: customer.tenantId,
    customerId: customer.id,
    conversationId: conversation.id,
    messageId: message.id,
    createdAt: now(),
  });
  return customer;
}

export function customerView(state, customer) {
  const conversations = (state.conversations || []).filter((item) => item.tenantId === customer.tenantId && (item.contactId && customer.contactIds?.includes(item.contactId) || customer.conversationIds?.includes(item.id)));
  const leads = (state.leads || []).filter((item) => item.tenantId === customer.tenantId && (item.contactId && customer.contactIds?.includes(item.contactId) || customer.leadIds?.includes(item.id)));
  const opportunities = (state.opportunities || []).filter((item) => item.tenantId === customer.tenantId && item.customerId === customer.id);
  const tasks = (state.tasks || []).filter((item) => item.tenantId === customer.tenantId && item.customerId === customer.id).map((item) => ({ ...item, overdue: item.status !== 'completed' && Boolean(item.dueAt && new Date(item.dueAt).getTime() < Date.now()) }));
  const orders = (state.orderFixtures || []).filter((item) => item.tenantId === customer.tenantId && (item.customerId === customer.id || customer.orderIds?.includes(item.id)));
  const wooOrders = (state.wooOrders || []).filter((item) => item.tenantId === customer.tenantId && ((customer.wooCustomerIds || []).includes(item.customerWooId) || (customer.verifiedWooOrderIds || []).includes(item.id)));
  return { ...customer, conversations, leads, opportunities, tasks, orders, wooOrders, notes: (state.notes || []).filter((item) => item.tenantId === customer.tenantId && (item.customerId === customer.id || item.conversationId && conversations.some((conversation) => conversation.id === item.conversationId))), timeline: customerTimeline(state, customer) };
}

export function customerTimeline(state, customer) {
  const conversationIds = new Set((state.conversations || []).filter((item) => item.tenantId === customer.tenantId && (customer.contactIds?.includes(item.contactId) || customer.conversationIds?.includes(item.id))).map((item) => item.id));
  const messages = (state.messages || []).filter((item) => conversationIds.has(item.conversationId)).map((item) => ({ id: item.id, type: item.direction === 'inbound' ? 'message.received' : 'message.sent', label: item.direction === 'inbound' ? item.text : `Respuesta: ${item.text}`, createdAt: item.createdAt, conversationId: item.conversationId }));
  const notes = (state.notes || []).filter((item) => item.customerId === customer.id || conversationIds.has(item.conversationId)).map((item) => ({ id: item.id, type: 'note.created', label: `Nota: ${item.text}`, createdAt: item.createdAt, conversationId: item.conversationId }));
  const events = (state.crmEvents || []).filter((item) => item.customerId === customer.id).map((item) => ({ id: item.id, type: item.type, label: item.type, createdAt: item.createdAt }));
  return [...messages, ...notes, ...events].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 200);
}

export const testing = { normalizeEmail, normalizeName, normalizePhone, customerFromContact, normalizeCustomerState, resolveCustomer, linkIdentity, unlinkIdentity, captureCommercialFacts, customerView, customerTimeline, LEAD_PIPELINE };
