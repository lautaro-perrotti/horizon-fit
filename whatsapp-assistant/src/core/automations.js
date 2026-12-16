import crypto from 'node:crypto';
import { applyConversationAction } from './conversation-state.js';
import { createTask, createOpportunity, updateOpportunity, recordCommercialEvent } from './opportunities.js';

export const AUTOMATION_STATUSES = ['active', 'inactive'];
export const EXECUTION_STATUSES = ['pending', 'scheduled', 'running', 'completed', 'failed', 'cancelled', 'skipped'];
export const ACTION_TYPES = [
  'send_template', 'create_task', 'assign_operator', 'change_conversation', 'add_tag', 'add_note',
  'create_lead', 'update_lead', 'create_opportunity', 'update_opportunity_stage', 'create_alert',
  'notify_operator', 'request_human', 'reactivate_assistant', 'update_customer',
];

const now = () => new Date().toISOString();
const makeId = (prefix) => `${prefix}_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
const MAX_AUTOMATION_DEPTH = 3;
const RETRY_DELAYS_MS = [1_000, 5_000, 30_000];

export const DEFAULT_TEMPLATES = [
  { id: 'template_handoff_received', tenantId: 'horizon-fit', name: 'Solicitud de atención recibida', channel: 'internal', category: 'handoff', content: 'La conversación de {{customer.first_name}} necesita atención humana.', variables: ['customer.first_name'], status: 'active', version: 1 },
  { id: 'template_order_status', tenantId: 'horizon-fit', name: 'Actualización de pedido', channel: 'simulator', category: 'order', content: 'Hola {{customer.first_name}}. Tu pedido {{order.number}} cambió al estado {{order.status}}.', variables: ['customer.first_name', 'order.number', 'order.status'], status: 'active', version: 1 },
  { id: 'template_follow_up', tenantId: 'horizon-fit', name: 'Seguimiento comercial', channel: 'internal', category: 'follow_up', content: 'Revisar el interés de {{customer.display_name}} y la próxima acción de la oportunidad.', variables: ['customer.display_name'], status: 'active', version: 1 },
];

export const DEFAULT_AUTOMATIONS = [
  {
    id: 'automation_handoff_alert', tenantId: 'horizon-fit', name: 'Derivación comercial', description: 'Genera una alerta cuando una conversación pide atención humana.', status: 'active', priority: 10,
    trigger: { type: 'conversation.handoff_requested' }, conditions: [{ field: 'conversation.assistantEnabled', operator: 'equals', value: false }],
    actions: [{ type: 'create_alert', priority: 'high', title: 'La conversación necesita atención humana', message: 'La solicitud quedó pendiente para el equipo.' }, { type: 'notify_operator', message: 'Nueva solicitud de atención humana.' }], delayMs: 0, createdBy: 'system', version: 1,
  },
  {
    id: 'automation_task_overdue', tenantId: 'horizon-fit', name: 'Tarea vencida', description: 'Avisa al equipo cuando un seguimiento supera su vencimiento.', status: 'active', priority: 20,
    trigger: { type: 'task.overdue' }, conditions: [],
    actions: [{ type: 'create_alert', priority: 'normal', title: 'Tarea comercial vencida', message: 'Hay un seguimiento pendiente que requiere revisión.' }], delayMs: 0, createdBy: 'system', version: 1,
  },
  {
    id: 'automation_lead_follow_up', tenantId: 'horizon-fit', name: 'Seguimiento de nuevo lead', description: 'Crea una tarea interna para revisar un nuevo interés comercial.', status: 'active', priority: 30,
    trigger: { type: 'lead.created' }, conditions: [],
    actions: [{ type: 'create_task', taskType: 'request_follow_up', title: 'Revisar nuevo interés comercial', dueInHours: 24 }], delayMs: 0, createdBy: 'system', version: 1,
  },
  {
    id: 'automation_opportunity_follow_up', tenantId: 'horizon-fit', name: 'Próxima acción de oportunidad', description: 'Crea una tarea cuando una oportunidad entra en seguimiento.', status: 'active', priority: 40,
    trigger: { type: 'opportunity.stage_changed' }, conditions: [{ field: 'event.to', operator: 'in', value: ['interested', 'qualified', 'follow_up'] }],
    actions: [{ type: 'create_task', taskType: 'unresolved_opportunity', title: 'Definir próxima acción de oportunidad', dueInHours: 24 }], delayMs: 0, createdBy: 'system', version: 1,
  },
  {
    id: 'automation_order_update_alert', tenantId: 'horizon-fit', name: 'Actualización de pedido', description: 'Registra una alerta cuando cambia el estado de un pedido fixture.', status: 'active', priority: 50,
    trigger: { type: 'order.status_changed' }, conditions: [],
    actions: [{ type: 'create_alert', priority: 'normal', title: 'Pedido actualizado', message: 'Se registró un cambio de estado en un pedido.' }], delayMs: 0, createdBy: 'system', version: 1,
  },
  {
    id: 'automation_inventory_out_of_stock', tenantId: 'horizon-fit', name: 'Producto sin stock', description: 'Avisa al equipo cuando la sincronización detecta una falta de stock.', status: 'active', priority: 60,
    trigger: { type: 'inventory.out_of_stock' }, conditions: [],
    actions: [{ type: 'create_alert', priority: 'normal', title: 'Producto sin stock', message: 'La sincronización de WooCommerce detectó un producto sin disponibilidad.' }], delayMs: 0, createdBy: 'system', version: 1,
  },
  {
    id: 'automation_shipping_missing', tenantId: 'horizon-fit', name: 'Dato de envío faltante', description: 'Registra una alerta interna cuando una cotización no puede resolverse.', status: 'active', priority: 70,
    trigger: { type: 'shipping.quote_unavailable' }, conditions: [],
    actions: [{ type: 'create_alert', priority: 'low', title: 'Cotización de envío pendiente', message: 'Faltan datos o una tarifa respaldada para responder la consulta.' }], delayMs: 0, createdBy: 'system', version: 1,
  },
];

function clone(value) { return JSON.parse(JSON.stringify(value)); }

export function ensureAutomationState(state) {
  state.automations ||= [];
  state.automationExecutions ||= [];
  state.automationJobs ||= [];
  state.messageTemplates ||= [];
  state.crmEvents ||= [];
  for (const template of DEFAULT_TEMPLATES) if (!state.messageTemplates.some((item) => item.id === template.id && item.tenantId === template.tenantId)) state.messageTemplates.push({ ...template, createdAt: now(), updatedAt: now() });
  for (const automation of DEFAULT_AUTOMATIONS) if (!state.automations.some((item) => item.id === automation.id && item.tenantId === automation.tenantId)) state.automations.push({ ...clone(automation), createdAt: now(), updatedAt: now() });
  for (const rule of state.automations) {
    rule.status = AUTOMATION_STATUSES.includes(rule.status) ? rule.status : 'inactive';
    rule.priority = Number.isFinite(Number(rule.priority)) ? Number(rule.priority) : 100;
    rule.trigger ||= { type: '' };
    rule.conditions ||= [];
    rule.actions ||= [];
    rule.delayMs = Math.max(0, Number(rule.delayMs || 0));
    rule.updatedAt ||= rule.createdAt || now();
  }
  return state;
}

export function appendAutomationEvent(state, type, payload = {}, { tenantId = payload.tenantId, entityType = null, entityId = null, source = 'system', automationDepth = 0, eventId = null } = {}) {
  ensureAutomationState(state);
  if (eventId) {
    const existing = state.crmEvents.find((item) => item.id === eventId && item.tenantId === (tenantId || null));
    if (existing) return existing;
  }
  const event = {
    id: eventId || makeId('event'), type, tenantId: tenantId || null, entityType, entityId,
    payload: { ...payload }, source, automationDepth: Number(automationDepth || 0), createdAt: now(),
  };
  state.crmEvents.push(event);
  return event;
}

function getField(value, path) {
  return String(path || '').split('.').reduce((current, part) => current == null ? undefined : current[part], value);
}

function eventContext(state, event) {
  const payload = event.payload || {};
  const conversationId = event.conversationId || payload.conversationId || event.entityType === 'conversation' && event.entityId || null;
  const customerId = event.customerId || payload.customerId || event.entityType === 'customer' && event.entityId || null;
  const opportunityId = event.opportunityId || payload.opportunityId || event.entityType === 'opportunity' && event.entityId || null;
  const taskId = event.taskId || payload.taskId || event.entityType === 'task' && event.entityId || null;
  const orderId = event.orderId || payload.orderId || event.entityType === 'order' && event.entityId || null;
  const conversation = state.conversations.find((item) => item.id === conversationId && item.tenantId === event.tenantId) || null;
  const contact = state.contacts.find((item) => item.id === conversation?.contactId && item.tenantId === event.tenantId) || null;
  const customer = state.customers.find((item) => item.id === customerId && item.tenantId === event.tenantId) || state.customers.find((item) => item.contactIds?.includes(conversation?.contactId) && item.tenantId === event.tenantId) || null;
  const opportunity = state.opportunities.find((item) => item.id === opportunityId && item.tenantId === event.tenantId) || null;
  const task = state.tasks.find((item) => item.id === taskId && item.tenantId === event.tenantId) || null;
  const order = state.orderFixtures.find((item) => item.id === orderId && item.tenantId === event.tenantId) || (state.wooOrders || []).find((item) => item.id === orderId && item.tenantId === event.tenantId) || null;
  return { event, payload, conversation, contact, customer, opportunity, task, order };
}

function compare(actual, operator, expected) {
  if (operator === 'exists') return expected ? actual !== undefined && actual !== null : actual === undefined || actual === null;
  if (operator === 'in') return Array.isArray(expected) && expected.includes(actual);
  if (operator === 'contains') return Array.isArray(actual) ? actual.includes(expected) : String(actual || '').toLowerCase().includes(String(expected || '').toLowerCase());
  if (operator === 'not_equals') return actual !== expected;
  return actual === expected;
}

export function matchesAutomation(rule, state, event) {
  if (rule.status !== 'active' || rule.trigger?.type !== event.type || rule.tenantId !== event.tenantId) return false;
  if (Number(event.automationDepth || 0) > MAX_AUTOMATION_DEPTH) return false;
  const context = eventContext(state, event);
  return (rule.conditions || []).every((condition) => {
    const actual = String(condition.field || '').startsWith('event.')
      ? getField({ ...event, ...(event.payload || {}) }, String(condition.field).slice('event.'.length))
      : getField({ event, ...context, ...context.payload }, condition.field);
    return compare(actual, condition.operator || 'equals', condition.value);
  });
}

function executionKey(ruleId, eventId) { return `${ruleId}:${eventId}`; }

function findExecution(state, ruleId, eventId) {
  return state.automationExecutions.find((item) => item.ruleId === ruleId && item.eventId === eventId) || null;
}

function targetIds(state, event) {
  const context = eventContext(state, event);
  return { ...context, conversationId: context.conversation?.id || event.conversationId || event.payload?.conversationId || null, customerId: context.customer?.id || event.customerId || event.payload?.customerId || null, opportunityId: context.opportunity?.id || event.opportunityId || event.payload?.opportunityId || null, taskId: context.task?.id || event.taskId || event.payload?.taskId || null };
}

function recordActionEvent(state, type, target, payload, execution) {
  return appendAutomationEvent(state, type, { ...payload, conversationId: target.conversationId, customerId: target.customerId, opportunityId: target.opportunityId, taskId: target.taskId }, { tenantId: execution.tenantId, source: 'automation', automationDepth: Number(execution.automationDepth || 0) + 1 });
}

function renderTemplate(content, values) {
  const missing = [];
  const rendered = String(content || '').replace(/{{\s*([^}]+?)\s*}}/g, (_, key) => {
    const value = getField(values, key.trim());
    if (value === undefined || value === null || value === '') { missing.push(key.trim()); return ''; }
    return String(value);
  });
  if (missing.length) throw new Error(`template_variables_missing:${missing.join(',')}`);
  return rendered;
}

function templateValues(target) {
  return {
    customer: { first_name: target.customer?.firstName || target.customer?.displayName?.split(/\s+/)[0], display_name: target.customer?.displayName },
    order: { number: target.order?.number, status: target.order?.status },
    conversation: { id: target.conversation?.id, channel: target.conversation?.channel },
    opportunity: { id: target.opportunity?.id, stage: target.opportunity?.stage },
    task: { id: target.task?.id, title: target.task?.title },
  };
}

function addAlert(state, input, execution, target) {
  state.alerts ||= [];
  const sourceKey = `${execution.id}:${input.title || 'alert'}`;
  if (state.alerts.some((item) => item.automationSourceKey === sourceKey)) return null;
  if (target.conversationId && state.alerts.some((item) => item.status === 'open' && item.conversationId === target.conversationId && item.title === String(input.title || 'Alerta de automatización').slice(0, 160))) return null;
  const alert = { id: makeId('alert'), tenantId: execution.tenantId, conversationId: target.conversationId || null, customerId: target.customerId || null, opportunityId: target.opportunityId || null, type: input.type || 'automation', priority: input.priority || 'normal', status: 'open', title: String(input.title || 'Alerta de automatización').slice(0, 160), message: String(input.message || '').slice(0, 1000), sourceEventId: execution.eventId, automationId: execution.ruleId, automationExecutionId: execution.id, automationSourceKey: sourceKey, createdAt: now(), acknowledgedAt: null, acknowledgedBy: null };
  state.alerts.push(alert);
  return alert;
}

function executeAction(state, action, target, execution, { dryRun = false } = {}) {
  const effect = { type: action.type, ok: true };
  if (dryRun) return { ...effect, preview: true, input: clone(action) };
  if (!ACTION_TYPES.includes(action.type)) throw new Error(`unsupported_automation_action:${action.type}`);
  if (action.type === 'create_alert' || action.type === 'notify_operator') { const alert = addAlert(state, { ...action, type: action.type === 'notify_operator' ? 'operator_notification' : 'automation' }, execution, target); return { ...effect, alertId: alert?.id || null }; }
  if (action.type === 'create_task') { const dueAt = action.dueAt || (action.dueInHours ? new Date(Date.now() + Number(action.dueInHours) * 3_600_000).toISOString() : null); const task = createTask(state, { tenantId: execution.tenantId, customerId: target.customerId, opportunityId: target.opportunityId, conversationId: target.conversationId, type: action.taskType, title: action.title, description: action.description, assignedTo: action.assignedTo || target.conversation?.assignedTo || target.opportunity?.assignedTo || null, dueAt, priority: action.priority || 'normal' }); return { ...effect, taskId: task.id }; }
  if (action.type === 'assign_operator') { const operator = String(action.operatorId || '').trim() || null; if (target.conversation) target.conversation.assignedTo = operator; if (target.opportunity) target.opportunity.assignedTo = operator; if (target.task) target.task.assignedTo = operator; recordActionEvent(state, 'conversation.assigned', target, { operatorId: operator }, execution); return { ...effect, operatorId: operator }; }
  if (action.type === 'change_conversation') { if (!target.conversation) throw new Error('conversation_required'); applyConversationAction(target.conversation, action.state || action.action); recordActionEvent(state, 'conversation.updated', target, { state: target.conversation.status, humanState: target.conversation.humanState }, execution); return { ...effect, conversationStatus: target.conversation.status }; }
  if (action.type === 'request_human') { if (!target.conversation) throw new Error('conversation_required'); applyConversationAction(target.conversation, 'handoff'); recordActionEvent(state, 'conversation.handoff_requested', target, { reason: action.reason || 'automation' }, execution); return { ...effect, conversationStatus: 'pending' }; }
  if (action.type === 'reactivate_assistant') { if (!target.conversation) throw new Error('conversation_required'); applyConversationAction(target.conversation, 'reactivate'); recordActionEvent(state, 'conversation.reopened', target, {}, execution); return { ...effect, assistantEnabled: true }; }
  if (action.type === 'add_tag') { const tag = String(action.tag || '').trim(); if (!tag) throw new Error('tag_required'); if (target.contact) target.contact.tags = [...new Set([...(target.contact.tags || []), tag])]; if (target.customer) target.customer.tags = [...new Set([...(target.customer.tags || []), tag])]; return { ...effect, tag }; }
  if (action.type === 'add_note') { state.notes ||= []; const note = { id: makeId('note'), tenantId: execution.tenantId, customerId: target.customerId, conversationId: target.conversationId, opportunityId: target.opportunityId, author: action.author || 'automation', text: String(action.text || action.message || '').slice(0, 2000), source: 'automation', automationId: execution.ruleId, createdAt: now() }; state.notes.push(note); return { ...effect, noteId: note.id }; }
  if (action.type === 'create_lead') { if (!target.customer) throw new Error('customer_required'); const existing = state.leads.find((lead) => lead.tenantId === execution.tenantId && lead.customerId === target.customer.id && lead.conversationId === target.conversationId && !['converted', 'lost'].includes(lead.status)); if (existing) return { ...effect, leadId: existing.id, created: false }; const lead = { id: makeId('lead'), tenantId: execution.tenantId, customerId: target.customer.id, contactId: target.conversation?.contactId || target.customer.contactIds?.[0] || null, conversationId: target.conversationId, channel: target.conversation?.channel || null, status: 'new', products: [], productRefs: [], categories: [], sizes: [], colors: [], intent: action.intent || 'interest', assignedTo: action.assignedTo || null, notes: action.notes || 'Capturado por automatización.', createdAt: now(), updatedAt: now() }; state.leads.push(lead); target.customer.leadIds = [...new Set([...(target.customer.leadIds || []), lead.id])]; recordActionEvent(state, 'lead.created', target, { leadId: lead.id }, execution); return { ...effect, leadId: lead.id, created: true }; }
  if (action.type === 'update_lead') { const lead = state.leads.find((item) => item.id === (action.leadId || target.event.payload?.leadId) && item.tenantId === execution.tenantId); if (!lead) throw new Error('lead_not_found'); if (action.status) lead.status = action.status; if (action.assignedTo !== undefined) lead.assignedTo = action.assignedTo || null; lead.updatedAt = now(); recordActionEvent(state, 'lead.updated', target, { leadId: lead.id, status: lead.status }, execution); return { ...effect, leadId: lead.id }; }
  if (action.type === 'create_opportunity') { if (!target.customer) throw new Error('customer_required'); const result = createOpportunity(state, { tenantId: execution.tenantId, customerId: target.customer.id, conversationId: target.conversationId, channel: target.conversation?.channel, products: action.products || [], stage: action.stage || 'new', assignedTo: action.assignedTo || null }); return { ...effect, opportunityId: result.opportunity.id, created: result.created }; }
  if (action.type === 'update_opportunity_stage') { if (!target.opportunity) throw new Error('opportunity_not_found'); const opportunity = updateOpportunity(state, target.opportunity.id, execution.tenantId, { stage: action.stage, nextAction: action.nextAction, priority: action.priority }); return { ...effect, opportunityId: opportunity.id, stage: opportunity.stage }; }
  if (action.type === 'update_customer') { if (!target.customer) throw new Error('customer_required'); if (Array.isArray(action.tags)) target.customer.tags = [...new Set(action.tags.map(String))]; if (Array.isArray(action.preferences)) target.customer.preferences = [...new Set(action.preferences.map(String))]; return { ...effect, customerId: target.customer.id }; }
  if (action.type === 'send_template') {
    const template = state.messageTemplates.find((item) => item.id === action.templateId && item.tenantId === execution.tenantId && item.status === 'active');
    if (!template) throw new Error('template_not_found_or_inactive');
    const text = renderTemplate(template.content, templateValues(target));
    state.automationDeliveries ||= [];
    const delivery = { id: makeId('delivery'), tenantId: execution.tenantId, conversationId: target.conversationId, channel: target.conversation?.channel || template.channel, templateId: template.id, text, status: target.conversation?.channel === 'simulator' ? 'simulated' : 'simulation_only', executionId: execution.id, createdAt: now() };
    state.automationDeliveries.push(delivery);
    return { ...effect, deliveryId: delivery.id, status: delivery.status, externalSendBlocked: delivery.status === 'simulation_only' };
  }
  return effect;
}

export function createAutomation(state, input = {}) {
  ensureAutomationState(state);
  const rule = { id: makeId('automation'), tenantId: input.tenantId, name: String(input.name || 'Nueva automatización').slice(0, 120), description: String(input.description || '').slice(0, 500), status: input.status === 'active' ? 'active' : 'inactive', trigger: { type: String(input.trigger?.type || input.triggerType || '').slice(0, 120) }, conditions: Array.isArray(input.conditions) ? input.conditions.slice(0, 20) : [], actions: Array.isArray(input.actions) ? input.actions.slice(0, 20) : [], priority: Number(input.priority || 100), delayMs: Math.max(0, Number(input.delayMs || 0)), createdAt: now(), updatedAt: now(), createdBy: input.createdBy || 'dashboard', version: 1 };
  state.automations.push(rule);
  return rule;
}

export function updateAutomation(state, automationId, tenantId, updates = {}) {
  const rule = state.automations.find((item) => item.id === automationId && item.tenantId === tenantId);
  if (!rule) return null;
  if (updates.name !== undefined) rule.name = String(updates.name).slice(0, 120);
  if (updates.description !== undefined) rule.description = String(updates.description).slice(0, 500);
  if (updates.status !== undefined && AUTOMATION_STATUSES.includes(updates.status)) rule.status = updates.status;
  if (updates.trigger) rule.trigger = { type: String(updates.trigger.type || '').slice(0, 120) };
  if (Array.isArray(updates.conditions)) rule.conditions = updates.conditions.slice(0, 20);
  if (Array.isArray(updates.actions)) rule.actions = updates.actions.slice(0, 20);
  if (updates.priority !== undefined) rule.priority = Number(updates.priority || 100);
  if (updates.delayMs !== undefined) rule.delayMs = Math.max(0, Number(updates.delayMs || 0));
  rule.version = Number(rule.version || 1) + 1;
  rule.updatedAt = now();
  return rule;
}

export function duplicateAutomation(state, automationId, tenantId) {
  const original = state.automations.find((item) => item.id === automationId && item.tenantId === tenantId);
  if (!original) return null;
  return createAutomation(state, { ...clone(original), id: undefined, name: `${original.name} · copia`, status: 'inactive', createdBy: 'dashboard' });
}

export function deleteAutomation(state, automationId, tenantId) {
  const index = state.automations.findIndex((item) => item.id === automationId && item.tenantId === tenantId);
  if (index < 0) return false;
  state.automations.splice(index, 1);
  return true;
}

export function createTemplate(state, input = {}) {
  ensureAutomationState(state);
  const template = { id: makeId('template'), tenantId: input.tenantId, name: String(input.name || 'Nueva plantilla').slice(0, 120), channel: String(input.channel || 'simulator').slice(0, 40), category: String(input.category || 'general').slice(0, 60), content: String(input.content || '').slice(0, 4000), variables: [...new Set((String(input.content || '').match(/{{\s*([^}]+?)\s*}}/g) || []).map((value) => value.replace(/[{}\s]/g, '')))], status: input.status === 'active' ? 'active' : 'inactive', version: 1, createdAt: now(), updatedAt: now() };
  state.messageTemplates.push(template);
  return template;
}

export function updateTemplate(state, templateId, tenantId, updates = {}) {
  const template = state.messageTemplates.find((item) => item.id === templateId && item.tenantId === tenantId);
  if (!template) return null;
  if (updates.name !== undefined) template.name = String(updates.name).slice(0, 120);
  if (updates.channel !== undefined) template.channel = String(updates.channel).slice(0, 40);
  if (updates.category !== undefined) template.category = String(updates.category).slice(0, 60);
  if (updates.content !== undefined) { template.content = String(updates.content).slice(0, 4000); template.variables = [...new Set((template.content.match(/{{\s*([^}]+?)\s*}}/g) || []).map((value) => value.replace(/[{}\s]/g, '')))]; }
  if (updates.status !== undefined) template.status = updates.status === 'active' ? 'active' : 'inactive';
  template.version = Number(template.version || 1) + 1; template.updatedAt = now();
  return template;
}

export function executeAutomation(state, rule, event, { dryRun = false, fromJob = false, ignoreDelay = false } = {}) {
  ensureAutomationState(state);
  const existing = findExecution(state, rule.id, event.id);
  if (existing && ['completed', 'running', 'skipped'].includes(existing.status)) return existing;
  if (existing && existing.status === 'scheduled' && !fromJob) return existing;
  if (existing && existing.status === 'failed' && !fromJob) return existing;
  const execution = existing || { id: makeId('execution'), tenantId: event.tenantId, ruleId: rule.id, eventId: event.id, status: 'running', attempts: 0, actions: [], createdAt: now() };
  execution.status = 'running'; execution.attempts = Number(execution.attempts || 0) + 1; execution.startedAt = now(); execution.automationDepth = Number(event.automationDepth || 0); execution.error = null;
  if (!existing) state.automationExecutions.push(execution);
  if (Number(event.automationDepth || 0) > MAX_AUTOMATION_DEPTH) { execution.status = 'skipped'; execution.error = 'automation_depth_limit'; execution.finishedAt = now(); return execution; }
  try {
    const target = targetIds(state, event);
    if (rule.delayMs > 0 && !dryRun && !ignoreDelay) {
      execution.status = 'scheduled'; execution.runAt = new Date(Date.now() + rule.delayMs).toISOString();
      state.automationJobs.push({ id: makeId('job'), tenantId: event.tenantId, executionId: execution.id, ruleId: rule.id, eventId: event.id, status: 'scheduled', runAt: execution.runAt, attempts: 0, createdAt: now() });
      return execution;
    }
    execution.actions = rule.actions.map((action) => executeAction(state, action, target, execution, { dryRun }));
    execution.status = 'completed'; execution.finishedAt = now(); execution.durationMs = Date.now() - new Date(execution.startedAt).getTime();
    return execution;
  } catch (error) {
    execution.status = 'failed'; execution.error = String(error.message || error).slice(0, 500); execution.finishedAt = now(); execution.durationMs = Date.now() - new Date(execution.startedAt).getTime();
    if (!dryRun && execution.attempts < 3) { const delay = RETRY_DELAYS_MS[execution.attempts - 1] || RETRY_DELAYS_MS.at(-1); state.automationJobs.push({ id: makeId('job'), tenantId: event.tenantId, executionId: execution.id, ruleId: rule.id, eventId: event.id, status: 'scheduled', runAt: new Date(Date.now() + delay).toISOString(), attempts: execution.attempts, createdAt: now() }); }
    return execution;
  }
}

export function processAutomationEvents(state, { tenantId, dryRun = false, limit = 200 } = {}) {
  ensureAutomationState(state);
  const events = state.crmEvents.filter((event) => (!tenantId || event.tenantId === tenantId)).slice(-limit);
  const executions = [];
  const rules = state.automations.filter((rule) => (!tenantId || rule.tenantId === tenantId)).sort((a, b) => Number(a.priority || 100) - Number(b.priority || 100));
  for (const event of events) for (const rule of rules) if (matchesAutomation(rule, state, event)) executions.push(executeAutomation(state, rule, event, { dryRun }));
  return executions;
}

export function runAutomationJobs(state, { tenantId, nowAt = Date.now() } = {}) {
  ensureAutomationState(state);
  const completed = [];
  for (const job of state.automationJobs.filter((item) => item.status === 'scheduled' && (!tenantId || item.tenantId === tenantId) && new Date(item.runAt).getTime() <= nowAt)) {
    const rule = state.automations.find((item) => item.id === job.ruleId && item.tenantId === job.tenantId);
    const event = state.crmEvents.find((item) => item.id === job.eventId && item.tenantId === job.tenantId);
    if (!rule || !event) { job.status = 'cancelled'; continue; }
    const execution = executeAutomation(state, rule, event, { fromJob: true, ignoreDelay: true });
    job.status = execution.status === 'completed' ? 'completed' : execution.status === 'failed' ? 'failed' : 'running';
    job.completedAt = execution.finishedAt || null;
    completed.push(execution);
  }
  return completed;
}

export function cancelAutomationJob(state, jobId, tenantId) {
  const job = state.automationJobs.find((item) => item.id === jobId && item.tenantId === tenantId && ['scheduled', 'failed'].includes(item.status));
  if (!job) return null;
  job.status = 'cancelled'; job.cancelledAt = now();
  const execution = state.automationExecutions.find((item) => item.id === job.executionId);
  if (execution && execution.status === 'scheduled') execution.status = 'cancelled';
  return job;
}

export function automationMetrics(state, tenantId) {
  ensureAutomationState(state);
  const rules = state.automations.filter((item) => item.tenantId === tenantId);
  const executions = state.automationExecutions.filter((item) => item.tenantId === tenantId);
  const jobs = state.automationJobs.filter((item) => item.tenantId === tenantId);
  const byRule = {};
  for (const execution of executions) { byRule[execution.ruleId] ||= { total: 0, completed: 0, failed: 0, retries: 0, durationMs: 0 }; byRule[execution.ruleId].total += 1; byRule[execution.ruleId][execution.status] = (byRule[execution.ruleId][execution.status] || 0) + 1; byRule[execution.ruleId].retries += Math.max(0, Number(execution.attempts || 1) - 1); byRule[execution.ruleId].durationMs += Number(execution.durationMs || 0); }
  return { activeRules: rules.filter((item) => item.status === 'active').length, rulesTotal: rules.length, executionsTotal: executions.length, successfulExecutions: executions.filter((item) => item.status === 'completed').length, failedExecutions: executions.filter((item) => item.status === 'failed').length, retries: executions.reduce((sum, item) => sum + Math.max(0, Number(item.attempts || 1) - 1), 0), scheduledJobs: jobs.filter((item) => item.status === 'scheduled').length, actionsGenerated: executions.reduce((sum, item) => sum + (item.actions?.length || 0), 0), averageDurationMs: executions.length ? Math.round(executions.reduce((sum, item) => sum + Number(item.durationMs || 0), 0) / executions.length) : 0, byRule };
}

export const testing = { ensureAutomationState, appendAutomationEvent, matchesAutomation, createAutomation, updateAutomation, duplicateAutomation, deleteAutomation, createTemplate, updateTemplate, executeAutomation, processAutomationEvents, runAutomationJobs, cancelAutomationJob, automationMetrics, renderTemplate, ACTION_TYPES, EXECUTION_STATUSES, DEFAULT_AUTOMATIONS, DEFAULT_TEMPLATES };
