import crypto from 'node:crypto';

export const OPPORTUNITY_STAGES = ['new', 'contacted', 'interested', 'qualified', 'follow_up', 'converted', 'lost'];
export const OPPORTUNITY_PRIORITIES = ['low', 'normal', 'high', 'urgent'];
export const TASK_TYPES = ['contact_pending', 'needs_reply', 'stock_check', 'request_follow_up', 'order_review', 'escalated', 'unresolved_opportunity'];

const now = () => new Date().toISOString();
const makeId = (prefix) => `${prefix}_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
const daysBetween = (from, to = Date.now()) => Math.max(0, (new Date(to).getTime() - new Date(from).getTime()) / 86_400_000);

function cleanList(value, limit = 30) {
  return Array.isArray(value) ? value.map((item) => String(item).trim()).filter(Boolean).slice(0, limit) : [];
}

export function normalizeProductRef(ref, { conversationId = null, observedAt = now() } = {}) {
  if (typeof ref === 'string') return { productId: null, variationId: null, name: ref.trim(), size: null, color: null, url: null, conversationId, observedAt };
  const item = ref || {};
  return {
    productId: item.productId || item.id || null,
    variationId: item.variationId || null,
    name: String(item.name || '').trim() || null,
    size: item.size || item.talle || null,
    color: item.color || item.colorName || null,
    url: item.url || null,
    conversationId: item.conversationId || conversationId,
    observedAt: item.observedAt || observedAt,
  };
}

function appendStageHistory(opportunity, stage, at = now()) {
  opportunity.stageHistory ||= [];
  const last = opportunity.stageHistory.at(-1);
  if (last?.stage === stage) return false;
  opportunity.stageHistory.push({ stage, enteredAt: at });
  return true;
}

export function recordCommercialEvent(state, type, payload = {}, idempotencyKey = null) {
  state.crmEvents ||= [];
  if (idempotencyKey) {
    const existing = state.crmEvents.find((event) => event.idempotencyKey === idempotencyKey && event.tenantId === payload.tenantId);
    if (existing) return existing;
  }
  const event = { id: makeId('crm'), type, ...payload, idempotencyKey, createdAt: now() };
  state.crmEvents.push(event);
  return event;
}

export function opportunityFromLead(lead, state, { migrate = false } = {}) {
  const createdAt = lead.createdAt || now();
  const stage = OPPORTUNITY_STAGES.includes(lead.status) ? lead.status : 'new';
  const productRefs = (lead.productRefs?.length ? lead.productRefs : lead.products || []).map((ref) => normalizeProductRef(ref, { conversationId: lead.conversationId, observedAt: createdAt }));
  return {
    id: `opportunity_${lead.id}`,
    tenantId: lead.tenantId,
    customerId: lead.customerId || state.customers?.find((customer) => customer.contactIds?.includes(lead.contactId))?.id || null,
    leadId: lead.id,
    conversationId: lead.conversationId || null,
    channel: lead.channel || state.conversations?.find((item) => item.id === lead.conversationId)?.channel || null,
    productRefs,
    estimatedAmount: lead.budget || null,
    currency: 'ARS',
    stage,
    status: ['converted', 'lost'].includes(stage) ? 'closed' : 'open',
    assignedTo: lead.assignedTo || null,
    priority: lead.priority || 'normal',
    nextAction: lead.nextAction || null,
    nextActionAt: lead.nextActionAt || null,
    result: lead.result || null,
    orderId: null,
    conversion: null,
    stageHistory: [{ stage, enteredAt: createdAt }],
    lastActivityAt: lead.updatedAt || createdAt,
    createdAt,
    updatedAt: lead.updatedAt || createdAt,
    ...(migrate ? { migratedFrom: 'lead' } : {}),
  };
}

export function normalizeOpportunityState(state) {
  state.opportunities ||= [];
  state.tasks ||= [];
  state.crmEvents ||= [];
  for (const lead of state.leads || []) {
    let opportunity = state.opportunities.find((item) => item.tenantId === lead.tenantId && (item.leadId === lead.id || item.id === lead.opportunityId));
    if (!opportunity) {
      opportunity = opportunityFromLead(lead, state, { migrate: true });
      state.opportunities.push(opportunity);
    }
    lead.opportunityId = opportunity.id;
    opportunity.customerId ||= lead.customerId || null;
    opportunity.productRefs ||= (lead.products || []).map((item) => normalizeProductRef(item, { conversationId: lead.conversationId, observedAt: lead.createdAt }));
  }
  for (const opportunity of state.opportunities) {
    opportunity.productRefs ||= [];
    opportunity.stage = OPPORTUNITY_STAGES.includes(opportunity.stage) ? opportunity.stage : 'new';
    opportunity.status ||= ['converted', 'lost'].includes(opportunity.stage) ? 'closed' : 'open';
    opportunity.priority = OPPORTUNITY_PRIORITIES.includes(opportunity.priority) ? opportunity.priority : 'normal';
    opportunity.stageHistory ||= [{ stage: opportunity.stage, enteredAt: opportunity.createdAt || now() }];
    opportunity.lastActivityAt ||= opportunity.updatedAt || opportunity.createdAt || now();
  }
  for (const task of state.tasks) {
    task.status ||= 'open';
    task.type = TASK_TYPES.includes(task.type) ? task.type : 'request_follow_up';
    task.priority = OPPORTUNITY_PRIORITIES.includes(task.priority) ? task.priority : 'normal';
    task.createdAt ||= now();
    task.updatedAt ||= task.createdAt;
  }
  syncOverdueTaskEvents(state);
  return state;
}

export function syncOverdueTaskEvents(state, tenantId = null) {
  const at = now();
  for (const task of state.tasks || []) {
    if (tenantId && task.tenantId !== tenantId) continue;
    const overdue = task.status !== 'completed' && Boolean(task.dueAt && new Date(task.dueAt).getTime() < Date.now());
    if (overdue && !task.overdueRecordedAt) {
      task.overdueRecordedAt = at;
      recordCommercialEvent(state, 'task.overdue', { tenantId: task.tenantId, taskId: task.id, customerId: task.customerId, opportunityId: task.opportunityId });
    }
  }
  return state;
}

export function getOpportunity(state, opportunityId, tenantId) {
  return state.opportunities.find((item) => item.id === opportunityId && item.tenantId === tenantId) || null;
}

export function opportunityView(state, opportunity) {
  const customer = state.customers.find((item) => item.id === opportunity.customerId && item.tenantId === opportunity.tenantId) || null;
  const lead = state.leads.find((item) => item.id === opportunity.leadId && item.tenantId === opportunity.tenantId) || null;
  const conversation = state.conversations.find((item) => item.id === opportunity.conversationId && item.tenantId === opportunity.tenantId) || null;
  const tasks = state.tasks.filter((item) => item.tenantId === opportunity.tenantId && item.opportunityId === opportunity.id).map((task) => ({ ...task, overdue: task.status !== 'completed' && task.dueAt && new Date(task.dueAt).getTime() < Date.now() }));
  return { ...opportunity, customer, lead, conversation, tasks };
}

export function createOpportunity(state, input = {}) {
  normalizeOpportunityState(state);
  const existing = input.leadId && state.opportunities.find((item) => item.tenantId === input.tenantId && item.leadId === input.leadId);
  if (existing) return { opportunity: existing, created: false };
  const lead = input.leadId ? state.leads.find((item) => item.id === input.leadId && item.tenantId === input.tenantId) : null;
  const at = now();
  const opportunity = lead ? opportunityFromLead(lead, state) : {
    id: makeId('opportunity'), tenantId: input.tenantId, customerId: input.customerId || null, leadId: null, conversationId: input.conversationId || null, channel: input.channel || null,
    productRefs: cleanList(input.products).map((item) => normalizeProductRef(item, { conversationId: input.conversationId, observedAt: at })), estimatedAmount: Number.isFinite(Number(input.estimatedAmount)) ? Number(input.estimatedAmount) : null, currency: input.currency || 'ARS', stage: OPPORTUNITY_STAGES.includes(input.stage) ? input.stage : 'new', status: 'open', assignedTo: input.assignedTo || null, priority: OPPORTUNITY_PRIORITIES.includes(input.priority) ? input.priority : 'normal', nextAction: input.nextAction || null, nextActionAt: input.nextActionAt || null, result: null, orderId: null, conversion: null, stageHistory: [{ stage: OPPORTUNITY_STAGES.includes(input.stage) ? input.stage : 'new', enteredAt: at }], lastActivityAt: at, createdAt: at, updatedAt: at,
  };
  state.opportunities.push(opportunity);
  if (lead) lead.opportunityId = opportunity.id;
  recordCommercialEvent(state, 'opportunity.created', { tenantId: opportunity.tenantId, opportunityId: opportunity.id, customerId: opportunity.customerId, leadId: opportunity.leadId });
  return { opportunity, created: true };
}

export function updateOpportunity(state, opportunityId, tenantId, updates = {}) {
  const opportunity = getOpportunity(state, opportunityId, tenantId);
  if (!opportunity) return null;
  const at = now();
  const previousStage = opportunity.stage;
  if (updates.stage && OPPORTUNITY_STAGES.includes(updates.stage)) {
    opportunity.stage = updates.stage;
    opportunity.status = ['converted', 'lost'].includes(updates.stage) ? 'closed' : 'open';
    appendStageHistory(opportunity, updates.stage, at);
  }
  if (updates.assignedTo !== undefined) opportunity.assignedTo = updates.assignedTo || null;
  if (updates.priority && OPPORTUNITY_PRIORITIES.includes(updates.priority)) opportunity.priority = updates.priority;
  if (updates.nextAction !== undefined) opportunity.nextAction = String(updates.nextAction || '').slice(0, 500) || null;
  if (updates.nextActionAt !== undefined) opportunity.nextActionAt = updates.nextActionAt || null;
  if (updates.result !== undefined) opportunity.result = String(updates.result || '').slice(0, 500) || null;
  if (updates.estimatedAmount !== undefined) opportunity.estimatedAmount = Number.isFinite(Number(updates.estimatedAmount)) ? Number(updates.estimatedAmount) : null;
  if (updates.currency) opportunity.currency = String(updates.currency).slice(0, 8);
  if (Array.isArray(updates.productRefs)) opportunity.productRefs = updates.productRefs.slice(0, 30).map((item) => normalizeProductRef(item, { conversationId: opportunity.conversationId, observedAt: at }));
  if (updates.attribution === 'estimated') opportunity.conversion = { kind: 'estimated', reason: String(updates.reason || '').slice(0, 300), observedAt: at };
  opportunity.lastActivityAt = at;
  opportunity.updatedAt = at;
  recordCommercialEvent(state, 'opportunity.updated', { tenantId, opportunityId, customerId: opportunity.customerId, changes: Object.keys(updates) });
  if (previousStage !== opportunity.stage) recordCommercialEvent(state, 'opportunity.stage_changed', { tenantId, opportunityId, customerId: opportunity.customerId, from: previousStage, to: opportunity.stage });
  return opportunity;
}

export function convertOpportunity(state, opportunityId, tenantId, orderId) {
  const opportunity = getOpportunity(state, opportunityId, tenantId);
  if (!opportunity) return { ok: false, error: 'opportunity_not_found' };
  const order = state.orderFixtures.find((item) => item.id === orderId && item.tenantId === tenantId && item.authorized === true);
  if (!order || order.customerId !== opportunity.customerId) return { ok: false, error: 'verified_order_required' };
  const at = now();
  opportunity.orderId = order.id;
  opportunity.conversion = { kind: 'verified', orderId: order.id, convertedAt: at, amount: Number(order.total || 0), currency: order.currency || 'ARS' };
  const previousStage = opportunity.stage;
  opportunity.stage = 'converted';
  opportunity.status = 'closed';
  opportunity.result = 'Compra verificada';
  opportunity.lastActivityAt = at;
  opportunity.updatedAt = at;
  appendStageHistory(opportunity, 'converted', at);
  const customer = state.customers.find((item) => item.id === opportunity.customerId && item.tenantId === tenantId);
  if (customer) customer.orderIds = [...new Set([...(customer.orderIds || []), order.id])];
  recordCommercialEvent(state, 'opportunity.converted', { tenantId, opportunityId, customerId: opportunity.customerId, orderId: order.id, amount: order.total, currency: order.currency || 'ARS', verified: true });
  if (previousStage !== 'converted') recordCommercialEvent(state, 'opportunity.stage_changed', { tenantId, opportunityId, customerId: opportunity.customerId, from: previousStage, to: 'converted' });
  return { ok: true, opportunity, order };
}

export function createTask(state, input = {}) {
  const at = now();
  const task = { id: makeId('task'), tenantId: input.tenantId, customerId: input.customerId || null, opportunityId: input.opportunityId || null, conversationId: input.conversationId || null, type: TASK_TYPES.includes(input.type) ? input.type : 'request_follow_up', title: String(input.title || 'Seguimiento comercial').slice(0, 160), description: String(input.description || '').slice(0, 1_000), assignedTo: input.assignedTo || null, priority: OPPORTUNITY_PRIORITIES.includes(input.priority) ? input.priority : 'normal', dueAt: input.dueAt || null, status: 'open', completedAt: null, createdAt: at, updatedAt: at };
  state.tasks.push(task);
  recordCommercialEvent(state, 'task.created', { tenantId: task.tenantId, taskId: task.id, customerId: task.customerId, opportunityId: task.opportunityId });
  return task;
}

export function updateTask(state, taskId, tenantId, updates = {}) {
  const task = state.tasks.find((item) => item.id === taskId && item.tenantId === tenantId);
  if (!task) return null;
  const at = now();
  if (updates.status === 'completed') { task.status = 'completed'; task.completedAt = at; recordCommercialEvent(state, 'task.completed', { tenantId, taskId, customerId: task.customerId, opportunityId: task.opportunityId }); }
  else if (updates.status) task.status = ['open', 'in_progress', 'completed'].includes(updates.status) ? updates.status : task.status;
  if (updates.assignedTo !== undefined) task.assignedTo = updates.assignedTo || null;
  if (updates.dueAt !== undefined) task.dueAt = updates.dueAt || null;
  if (updates.priority && OPPORTUNITY_PRIORITIES.includes(updates.priority)) task.priority = updates.priority;
  if (updates.title !== undefined) task.title = String(updates.title).slice(0, 160);
  if (updates.description !== undefined) task.description = String(updates.description).slice(0, 1_000);
  task.updatedAt = at;
  return task;
}

export function taskView(task) {
  return { ...task, overdue: task.status !== 'completed' && Boolean(task.dueAt && new Date(task.dueAt).getTime() < Date.now()) };
}

export function getCommercialMetrics(state, tenantId) {
  const leads = state.leads.filter((item) => item.tenantId === tenantId);
  const opportunities = state.opportunities.filter((item) => item.tenantId === tenantId);
  const tasks = state.tasks.filter((item) => item.tenantId === tenantId).map(taskView);
  const open = opportunities.filter((item) => !['converted', 'lost'].includes(item.stage));
  const converted = opportunities.filter((item) => item.conversion?.kind === 'verified' || item.stage === 'converted');
  const byStage = Object.fromEntries(OPPORTUNITY_STAGES.map((stage) => [stage, opportunities.filter((item) => item.stage === stage).length]));
  const productCounts = new Map();
  for (const opportunity of opportunities) for (const ref of opportunity.productRefs || []) { const key = ref.productId || ref.name; if (key) productCounts.set(key, { key, name: ref.name || key, count: (productCounts.get(key)?.count || 0) + 1 }); }
  const channelCounts = new Map();
  const operatorCounts = new Map();
  for (const item of opportunities) { if (item.channel) channelCounts.set(item.channel, (channelCounts.get(item.channel) || 0) + 1); if (item.assignedTo) operatorCounts.set(item.assignedTo, (operatorCounts.get(item.assignedTo) || 0) + 1); }
  const stageDurations = [];
  for (const opportunity of opportunities) for (let index = 0; index < (opportunity.stageHistory || []).length; index += 1) { const entry = opportunity.stageHistory[index]; const next = opportunity.stageHistory[index + 1]; if (next) stageDurations.push(daysBetween(entry.enteredAt, next.enteredAt)); }
  return { leadsNew: leads.filter((item) => item.status === 'new').length, openOpportunities: open.length, opportunitiesTotal: opportunities.length, converted: converted.length, conversionRate: opportunities.length ? Math.round((converted.length / opportunities.length) * 1000) / 10 : 0, byStage, averageDaysPerStage: stageDurations.length ? Math.round((stageDurations.reduce((sum, value) => sum + value, 0) / stageDurations.length) * 10) / 10 : 0, staleOpportunities: open.filter((item) => daysBetween(item.lastActivityAt) >= 7).length, pendingTasks: tasks.filter((item) => item.status !== 'completed').length, overdueTasks: tasks.filter((item) => item.overdue).length, productsMostConsulted: [...productCounts.values()].sort((a, b) => b.count - a.count).slice(0, 10), byChannel: Object.fromEntries(channelCounts), byOperator: Object.fromEntries(operatorCounts) };
}

export const testing = { normalizeProductRef, normalizeOpportunityState, syncOverdueTaskEvents, opportunityFromLead, opportunityView, createOpportunity, updateOpportunity, convertOpportunity, createTask, updateTask, taskView, getCommercialMetrics, recordCommercialEvent, OPPORTUNITY_STAGES, OPPORTUNITY_PRIORITIES, TASK_TYPES };
