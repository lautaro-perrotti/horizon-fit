import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadState, mutate, mutateIfChanged, helpers } from './store.js';
import { config, getStartupConfigReport } from './config.js';
import { flushConversation, ingestInboundMessage, recoverPendingAgents } from './core/conversations.js';
import { searchProductsLive, searchKnowledgeLive } from './agent.js';
import { getWooCommerceDiagnostics, searchStorefrontProducts, testWooCommerceConnection } from './integrations/woocommerce.js';
import { getMetaStatus, testMetaConnection } from './meta.js';
import { getChannelAdapter, getChannelCatalog, isDispatchableChannel } from './channels/index.js';
import { resolveWhatsAppSendIdentifiers } from './channels/whatsapp-identifiers.js';
import { closeRealtimeClient, subscribeRealtime } from './realtime.js';
import { enqueueOutbound, retryOutbound, startOutboxWorker } from './outbox.js';
import { discardPendingAssistantWork, supersedePendingAssistantReplies } from './core/reply-queue.js';
import { validateEditableSettings } from './core/settings-policy.js';
import { authenticateRequest, checkLoginAttempt, clearLoginAttempts, createSessionValue, getAuthMode, sessionCookie, verifyLogin, recordLoginFailure } from './auth.js';
import { applyConversationAction, conversationProfile, displayChannel, matchesConversationFilters, normalizeContactForDashboard, normalizeConversationDashboardResponse, normalizeConversationState } from './core/conversation-state.js';
import { LEAD_PIPELINE, ensureCustomer, linkIdentity, normalizeCustomerState, normalizeEmail, normalizePhone, customerView, resolveCustomer, unlinkIdentity } from './core/crm.js';
import { OPPORTUNITY_PRIORITIES, OPPORTUNITY_STAGES, TASK_TYPES, createOpportunity, createTask, convertOpportunity, getCommercialMetrics, getOpportunity, normalizeOpportunityState, opportunityView, taskView, updateOpportunity, updateTask, recordCommercialEvent } from './core/opportunities.js';
import { ACTION_TYPES, appendAutomationEvent, automationMetrics, cancelAutomationJob, createAutomation, createTemplate, deleteAutomation, duplicateAutomation, ensureAutomationState, executeAutomation, processAutomationEvents, runAutomationJobs, updateAutomation, updateTemplate } from './core/automations.js';
import { SEMANTIC_ATTRIBUTES, SEMANTIC_STATUSES, compareSemanticProducts, ensureSemanticState, exportSemanticCatalog, getSemanticProduct, importSemanticReviews, interpretSemanticQuery, listSemanticProducts, semanticMetrics, updateSemanticAttribute, upsertSemanticSynonym } from './core/semantic-catalog.js';
import { commerceCatalogIntegrity, syncWooCommerceApi, syncWooFixtures, wooSyncStatus } from './integrations/woocommerce-sync.js';
import { calculateShippingQuote, ensureShippingState, importShippingRules, shippingMetrics } from './core/shipping.js';
import { runCommerceWorkflow, workflowCatalog } from './core/commerce-workflows.js';
import { enqueueTelegramAlertInState, sendTelegramTest, startTelegramWorker, telegramStatus } from './notifications/telegram.js';
import { recordKnowledgeHistory, validateKnowledgeInput } from './core/knowledge.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const PORT = config.port;
const WEBHOOK_PORT = config.webhookPort;

const send = (res, status, payload, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(JSON.stringify(payload)); };
const parseBody = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  let bytes = 0;
  let rejected = false;
  req.on('data', (chunk) => {
    if (rejected) return;
    bytes += chunk.length;
    if (bytes > 2_000_000) { rejected = true; req.pause(); reject(new Error('Payload too large')); return; }
    chunks.push(chunk);
  });
  req.on('end', () => {
    if (rejected) return;
    try {
      const raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
      resolve({ raw, data: raw ? JSON.parse(raw) : {} });
    } catch { reject(new Error('Invalid JSON')); }
  });
  req.on('error', reject);
});
const safePath = (pathname) => path.normalize(path.join(PUBLIC_DIR, pathname.replace(/^\//, '')));
const jsonPath = (url) => new URL(url, 'http://localhost');
const isSecureRequest = (req) => req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted === true;
const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
const requireAuth = (req, res) => { if (!authenticateRequest(req, config)) { send(res, 401, { error: 'unauthorized', loginMode: getAuthMode(config) }); return false; } return true; };
const findConversation = (state, id) => state.conversations.find((conversation) => conversation.id === id && conversation.tenantId === config.tenantId);
const logWebhook = (payload) => console.log(JSON.stringify({ event: 'webhook', at: new Date().toISOString(), ...payload }));

function deliverySummary(state, conversationId) {
  const entries = state.outbox.filter((item) => item.conversationId === conversationId);
  const successfulAt = entries
    .filter((item) => ['sent', 'delivered', 'read', 'simulated'].includes(item.status))
    .map((item) => item.statusAt || item.sentAt || item.createdAt)
    .sort()
    .at(-1) || '';
  const errors = entries.filter((item) => ['failed', 'retry_pending'].includes(item.status));
  const active = errors.filter((item) => !successfulAt || String(item.createdAt || '') > successfulAt);
  return { active: active.length, history: errors.length };
}

function overview() {
  const state = loadState();
  const tenantId = config.tenantId;
  const conversations = state.conversations.filter((item) => item.tenantId === tenantId);
  const messages = state.messages.filter((item) => item.tenantId === tenantId);
  const processingTimes = messages.filter((item) => item.source === 'assistant' && Number.isFinite(item.latencyMs)).map((item) => item.latencyMs).sort((a, b) => a - b);
  const responseTime = processingTimes.length ? `${(processingTimes[Math.ceil(processingTimes.length / 2) - 1] / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} s` : 'Sin datos';
  const activityByDay = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(); date.setHours(0, 0, 0, 0); date.setDate(date.getDate() - (6 - offset));
    const next = new Date(date); next.setDate(date.getDate() + 1);
    const dayMessages = messages.filter((item) => new Date(item.createdAt).getTime() >= date.getTime() && new Date(item.createdAt).getTime() < next.getTime());
    return { label: date.toLocaleDateString('es-AR', { weekday: 'short' }).replace('.', '').toUpperCase(), inbound: dayMessages.filter((item) => item.direction === 'inbound').length, outbound: dayMessages.filter((item) => item.direction === 'outbound' && item.source === 'assistant').length };
  });
  const commercial = getCommercialMetrics(state, tenantId);
  ensureAutomationState(state);
  return { activeConversations: conversations.filter((item) => item.status !== 'closed').length, received: messages.filter((item) => item.direction === 'inbound').length, newContacts: state.contacts.filter((item) => item.tenantId === tenantId && item.tags?.includes('nuevo')).length, leads: state.leads.filter((item) => item.tenantId === tenantId).length, pendingHuman: conversations.filter((item) => item.humanState === 'pending' || item.humanState === 'human').length, technicalErrors: conversations.filter((item) => item.technicalError).length, pendingDelivery: state.outbox.filter((item) => item.tenantId === tenantId && ['pending_send', 'sending'].includes(item.status)).length + conversations.reduce((total, item) => total + deliverySummary(state, item.id).active, 0), openAlerts: state.alerts.filter((item) => item.tenantId === tenantId && item.status === 'open').length, feedbackItems: state.feedback.filter((item) => item.tenantId === tenantId && item.status !== 'resolved').length, aiSpend: null, responseTime, toolCalls: messages.reduce((total, item) => total + (item.toolCalls?.length || 0), 0), activityByDay, commercial, automations: automationMetrics(state, tenantId) };
}

function runAutomationCycle(tenantId = config.tenantId, options = {}) {
  let result = [];
  mutateIfChanged((state) => {
    ensureAutomationState(state);
    result = [...runAutomationJobs(state, { tenantId }), ...processAutomationEvents(state, { tenantId, dryRun: options.dryRun === true })];
    return state;
  });
  return result;
}

async function runPlaygroundTurn({ data = {}, settingsOverride = null } = {}) {
  const text = String(data.text || '').trim();
  if (!text) throw new Error('text_required');
  const sourceChannel = ['whatsapp', 'instagram', 'messenger', 'webchat'].includes(String(data.channel || '').toLowerCase()) ? String(data.channel).toLowerCase() : 'simulator';
  const sessionId = String(data.sessionId || `playground:${helpers.id('session')}`).slice(0, 160);
  const result = ingestInboundMessage({ tenantId: config.tenantId, channel: 'simulator', externalUserId: sessionId, name: String(data.name || 'Cliente de prueba').slice(0, 120), text, messageId: String(data.messageId || helpers.id('playground')).slice(0, 200), type: 'text', metadata: { simulatedChannel: sourceChannel, playground: true } });
  if (result.disabled) throw new Error('channel_disabled');
  if (!result.duplicate && data.flush !== false) await flushConversation(result.conversationId, config.tenantId, { settingsOverride });
  runAutomationCycle(config.tenantId);
  const state = loadState();
  const conversation = state.conversations.find((item) => item.id === result.conversationId);
  const messages = state.messages.filter((item) => item.conversationId === result.conversationId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const lastAssistant = [...messages].reverse().find((item) => item.direction === 'outbound');
  return { ...result, simulatedChannel: sourceChannel, conversationId: result.conversationId, messages, conversation, reply: lastAssistant?.text || '', assistantMessage: lastAssistant || null };
}

async function api(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/auth/session') {
    const identity = authenticateRequest(req, config);
    return send(res, 200, { authenticated: Boolean(identity), mode: getAuthMode(config), username: identity?.username || null });
  }
  if (req.method === 'POST' && url.pathname === '/api/auth/login') {
    if (getAuthMode(config) !== 'credentials') return send(res, 409, { error: 'credentials_auth_not_configured', loginMode: 'legacy_token' });
    const ip = clientIp(req);
    if (!checkLoginAttempt(ip)) return send(res, 429, { error: 'too_many_login_attempts' }, { 'Retry-After': '600' });
    let data;
    try { ({ data } = await parseBody(req)); } catch { return send(res, 400, { error: 'invalid_json' }); }
    if (!verifyLogin(config, String(data.username || ''), String(data.password || ''))) {
      recordLoginFailure(ip);
      return send(res, 401, { error: 'invalid_credentials' });
    }
    clearLoginAttempts(ip);
    return send(res, 200, { authenticated: true, username: config.adminUsername }, { 'Set-Cookie': sessionCookie(config, createSessionValue(config, config.adminUsername), false, isSecureRequest(req)) });
  }
  if (req.method === 'POST' && url.pathname === '/api/auth/logout') {
    return send(res, 200, { authenticated: false }, { 'Set-Cookie': sessionCookie(config, '', true, isSecureRequest(req)) });
  }
  if (!requireAuth(req, res)) return;
  const tenantId = config.tenantId;
  const state = loadState();
  if (req.method === 'GET' && url.pathname === '/api/bootstrap') return send(res, 200, { tenant: state.tenants.find((item) => item.id === tenantId), settings: state.settings[tenantId], overview: overview() });
  if (req.method === 'GET' && url.pathname === '/api/overview') return send(res, 200, overview());
  if (req.method === 'GET' && url.pathname === '/api/channels') return send(res, 200, getChannelCatalog());
  if (req.method === 'GET' && url.pathname === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const cleanup = subscribeRealtime(res);
    req.on('close', () => { cleanup(); closeRealtimeClient(res); });
    return;
  }
  const channelMatch = url.pathname.match(/^\/api\/channels\/([^/]+)$/);
  if (channelMatch && req.method === 'POST') {
    const adapter = getChannelAdapter(channelMatch[1]);
    if (!adapter) return send(res, 404, { error: 'channel_not_found' });
    const { data } = await parseBody(req);
    if (data.action === 'test') return send(res, 200, adapter.testConnection ? await adapter.testConnection() : { ok: false, status: 'unsupported' });
    if (['enable', 'disable', 'pause', 'resume'].includes(data.action)) {
      const automationEnabled = data.action === 'enable' || data.action === 'resume';
      return send(res, 200, mutate((current) => {
        current.integrations[channelMatch[1]] = { ...(current.integrations[channelMatch[1]] || {}), enabled: true, automationEnabled, updatedAt: helpers.now() };
        current.audit ||= [];
        current.audit.push({ id: helpers.id('audit'), tenantId, action: automationEnabled ? 'channel_automation_resumed' : 'channel_automation_paused', actor: 'dashboard', channel: channelMatch[1], createdAt: helpers.now() });
        return { id: adapter.id, enabled: true, automationEnabled };
      }));
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/telegram/status') return send(res, 200, telegramStatus());
  if (req.method === 'POST' && url.pathname === '/api/telegram/test') return send(res, 200, await sendTelegramTest());
  if (req.method === 'GET' && url.pathname === '/api/whatsapp/status') return send(res, 200, getMetaStatus());
  if (req.method === 'POST' && url.pathname === '/api/whatsapp/test') return send(res, 200, await testMetaConnection());
  if (req.method === 'GET' && url.pathname === '/api/conversations') {
    const q = (url.searchParams.get('q') || '').toLowerCase();
    const channel = (url.searchParams.get('channel') || '').toLowerCase();
    const status = (url.searchParams.get('status') || '').toLowerCase();
    const operator = (url.searchParams.get('operator') || '').toLowerCase();
    const tag = url.searchParams.get('tag') || '';
    const conversations = state.conversations.filter((item) => item.tenantId === tenantId).map((item) => {
      normalizeConversationState(item);
      const messages = state.messages.filter((message) => message.conversationId === item.id && message.tenantId === tenantId);
      const delivery = deliverySummary(state, item.id);
      const contact = state.contacts.find((entry) => entry.id === item.contactId && entry.tenantId === tenantId);
      return { ...item, contact: normalizeContactForDashboard(contact, item.id), lastMessage: [...messages].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0], channel: displayChannel(item, messages), runtimeChannel: item.channel || messages.find((message) => message.channel)?.channel || 'simulator', simulated: item.channel === 'simulator', deliveryErrors: delivery.active, deliveryErrorHistory: delivery.history, _content: messages.map((message) => message.text || '').join(' ') };
    }).filter((item) => matchesConversationFilters(item, { q, channel, status, operator, tag, content: item._content })).map(({ _content, ...item }) => item).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    return send(res, 200, conversations);
  }
  const conversationNotesMatch = url.pathname.match(/^\/api\/conversations\/([^/]+)\/notes$/);
  if (req.method === 'GET' && conversationNotesMatch) { if (!findConversation(state, conversationNotesMatch[1])) return send(res, 404, { error: 'not_found' }); return send(res, 200, state.notes.filter((note) => note.tenantId === tenantId && note.conversationId === conversationNotesMatch[1]).sort((a, b) => a.createdAt.localeCompare(b.createdAt))); }
  const conversationMatch = url.pathname.match(/^\/api\/conversations\/([^/]+)$/);
  if (req.method === 'GET' && conversationMatch) {
    const conversation = findConversation(state, conversationMatch[1]);
    if (!conversation) return send(res, 404, { error: 'not_found' });
    normalizeConversationState(conversation);
    const messages = state.messages.filter((item) => item.conversationId === conversation.id && item.tenantId === tenantId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const contact = state.contacts.find((item) => item.id === conversation.contactId && item.tenantId === tenantId);
    const outbox = state.outbox.filter((item) => item.conversationId === conversation.id && item.tenantId === tenantId);
    const notes = state.notes.filter((item) => item.conversationId === conversation.id && item.tenantId === tenantId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const profile = conversationProfile(conversation, { messages, contact, notes, outbox, lead: state.leads.find((item) => item.conversationId === conversation.id && item.tenantId === tenantId) || null, alerts: state.alerts.filter((item) => item.tenantId === tenantId), feedback: state.feedback.filter((item) => item.tenantId === tenantId) });
    const customer = state.customers.find((item) => item.tenantId === tenantId && item.contactIds?.includes(conversation.contactId)) || null;
    return send(res, 200, normalizeConversationDashboardResponse({ ...conversation, channel: displayChannel(conversation, messages), runtimeChannel: conversation.channel || messages.find((item) => item.channel)?.channel || 'simulator', simulated: conversation.channel === 'simulator', contact, customerId: customer?.id || null, customer, messages, outbox, notes, lead: profile.lead, profile }));
  }
  if (req.method === 'POST' && conversationMatch) {
    const { data } = await parseBody(req); const conversation = findConversation(state, conversationMatch[1]); if (!conversation) return send(res, 404, { error: 'not_found' });
    if (data.action === 'toggle-assistant') return send(res, 200, mutate((current) => {
      const item = findConversation(current, conversation.id);
      const at = helpers.now();
      if (data.enabled) {
        const skipped = discardPendingAssistantWork(current, item.id, at);
        applyConversationAction(item, 'reactivate', at);
        current.audit ||= [];
        current.audit.push({ id: helpers.id('audit'), tenantId, conversationId: item.id, action: 'assistant_reactivated_without_replay', actor: 'dashboard', skippedPendingMessages: skipped, createdAt: at });
      } else {
        applyConversationAction(item, 'pause', at);
        supersedePendingAssistantReplies(current, item.id);
      }
      return item;
    }));
    if (data.action === 'handoff') return send(res, 200, mutate((current) => { const item = findConversation(current, conversation.id); const at = helpers.now(); applyConversationAction(item, 'handoff', at); current.alerts ||= []; if (!current.alerts.some((alert) => alert.conversationId === item.id && alert.type === 'human_handoff' && alert.status === 'open')) current.alerts.push({ id: helpers.id('alert'), tenantId, conversationId: item.id, type: 'human_handoff', priority: 'high', status: 'open', title: 'La conversación fue derivada a una persona', message: 'Un operador solicitó atención humana para esta conversación.', createdAt: at, acknowledgedAt: null, acknowledgedBy: null }); enqueueTelegramAlertInState(current, { tenantId, conversationId: item.id, type: 'human_handoff', title: 'Nueva solicitud de atención humana', text: 'Un operador derivó una conversación para atención humana.', dedupeKey: `handoff:${item.id}` }); current.audit ||= []; current.audit.push({ id: helpers.id('audit'), tenantId, conversationId: item.id, action: 'human_handoff_requested', actor: 'dashboard', createdAt: at }); supersedePendingAssistantReplies(current, item.id); return item; }));
    if (data.action === 'takeover' || data.action === 'pause' || data.action === 'resolve' || data.action === 'reopen' || data.action === 'close') return send(res, 200, mutate((current) => { const item = findConversation(current, conversation.id); applyConversationAction(item, data.action, helpers.now()); if (['takeover', 'pause', 'resolve', 'close', 'reopen'].includes(data.action)) supersedePendingAssistantReplies(current, item.id); return item; }));
    if (data.action === 'reactivate') {
      const live = loadState();
      const liveConversation = findConversation(live, conversation.id);
      const operatorMessage = live.messages.some((message) => message.conversationId === conversation.id && message.direction === 'outbound' && message.source === 'operator');
      if (liveConversation?.humanState === 'human' && (liveConversation.assignedTo || liveConversation.handoffTakenAt || operatorMessage)) return send(res, 409, { error: 'operator_ownership_active', message: 'La conversación tiene intervención humana registrada; el operador debe liberar el caso antes de reactivar la IA.' });
      return send(res, 200, mutate((current) => {
        const item = findConversation(current, conversation.id);
        const at = helpers.now();
        const skipped = discardPendingAssistantWork(current, item.id, at);
        applyConversationAction(item, 'reactivate', at);
        current.audit ||= [];
        current.audit.push({ id: helpers.id('audit'), tenantId, conversationId: item.id, action: 'assistant_reactivated_without_replay', actor: 'dashboard', skippedPendingMessages: skipped, createdAt: at });
        for (const alert of current.alerts.filter((entry) => entry.conversationId === item.id && entry.type === 'human_handoff' && entry.status === 'open')) { alert.status = 'acknowledged'; alert.acknowledgedAt = at; alert.acknowledgedBy = 'system'; }
        return item;
      }));
    }
    if (data.action === 'mark-read' || data.action === 'mark-unread') return send(res, 200, mutate((current) => { const item = findConversation(current, conversation.id); item.unread = data.action === 'mark-read' ? 0 : Math.max(1, Number(item.unread || 0)); item.updatedAt = helpers.now(); return item; }));
    if (data.action === 'retry-delivery') { const messageId = String(data.messageId || ''); if (!messageId) return send(res, 400, { error: 'message_id_required' }); const result = await retryOutbound(messageId, { tenantId, conversationId: conversation.id }); return send(res, result.ok === false ? 404 : 200, result); }
    if (data.action === 'assign') return send(res, 200, mutate((current) => { const item = findConversation(current, conversation.id); item.assignedTo = data.operatorId || null; item.updatedAt = helpers.now(); current.audit.push({ id: helpers.id('audit'), tenantId, conversationId: conversation.id, action: 'assign', actor: data.operatorId || 'unassigned', createdAt: helpers.now() }); return item; }));
    if (data.action === 'add-tag' || data.action === 'remove-tag') return send(res, 200, mutate((current) => { const item = findConversation(current, conversation.id); const contact = current.contacts.find((entry) => entry.id === item.contactId); contact.tags ||= []; if (data.action === 'add-tag' && data.tag && !contact.tags.includes(data.tag)) contact.tags.push(String(data.tag).slice(0, 40)); if (data.action === 'remove-tag' && data.tag) contact.tags = contact.tags.filter((tag) => tag !== data.tag); return contact; }));
    if (data.action === 'add-note') return send(res, 201, mutate((current) => { const note = { id: helpers.id('note'), tenantId, conversationId: conversation.id, author: data.author || 'Administrador', text: String(data.text || '').trim().slice(0, 2000), createdAt: helpers.now() }; if (!note.text) return null; current.notes.push(note); return note; }));
    if (data.action === 'send') {
      const text = String(data.text || '').trim(); if (!text) return send(res, 400, { error: 'text_required' });
      const channel = conversation.channel || state.messages.find((message) => message.conversationId === conversation.id && message.channel)?.channel || 'simulator';
      const contact = state.contacts.find((item) => item.id === conversation.contactId && item.tenantId === tenantId);
      const whatsappRecipient = channel === 'whatsapp' ? resolveWhatsAppSendIdentifiers({ conversation, contact }) : {};
      const outboundTo = channel === 'whatsapp' ? whatsappRecipient.phoneNumber || contact?.waId || null : conversation.externalUserId || contact?.waId;
      const outboundRecipient = channel === 'whatsapp' ? whatsappRecipient.bsuid || contact?.whatsappUserId || null : null;
      const message = mutate((current) => { const item = findConversation(current, conversation.id); applyConversationAction(item, 'takeover', helpers.now()); item.channel = channel; const createdAt = helpers.now(); const dispatchable = isDispatchableChannel(channel); const created = { id: helpers.id('msg'), tenantId, conversationId: conversation.id, direction: 'outbound', channel, type: 'text', text, status: dispatchable ? 'queued' : 'simulated', source: 'operator', createdAt }; current.messages.push(created); current.outbox.push({ id: helpers.id('out'), messageId: created.id, tenantId, conversationId: conversation.id, to: outboundTo, recipient: outboundRecipient, text, status: dispatchable ? 'pending_send' : 'simulated', source: 'operator', createdAt }); item.updatedAt = createdAt; item.unread = 0; supersedePendingAssistantReplies(current, item.id); return created; });
      await enqueueOutbound({ tenantId, conversationId: conversation.id, messageId: message.id, channel, to: outboundTo, recipient: outboundRecipient, text });
      const latest = loadState().messages.find((item) => item.id === message.id) || message;
      return send(res, 201, latest);
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/customers') {
    const q = String(url.searchParams.get('q') || '').toLowerCase();
    const channel = String(url.searchParams.get('channel') || '').toLowerCase();
    const tag = url.searchParams.get('tag') || '';
    const leadStatus = url.searchParams.get('leadStatus') || '';
    const operator = url.searchParams.get('operator') || '';
    normalizeCustomerState(state);
    const customers = state.customers.filter((customer) => customer.tenantId === tenantId).map((customer) => {
      const view = customerView(state, customer);
      const contact = state.contacts.find((item) => item.id === customer.contactIds?.[0]);
      return { ...customer, conversationCount: view.conversations.length, leadCount: view.leads.length, orderCount: view.orders.length, contact, leadStatuses: [...new Set(view.leads.map((lead) => lead.status))], operators: [...new Set(view.leads.map((lead) => lead.assignedTo).filter(Boolean))] };
    }).filter((customer) => {
      const text = `${customer.displayName} ${(customer.emails || []).map((item) => item.value).join(' ')} ${(customer.phones || []).map((item) => item.value).join(' ')} ${customer.wooCustomerId || ''}`.toLowerCase();
      const channelMatch = !channel || customer.identities?.some((identity) => identity.channel === channel);
      const leadMatch = !leadStatus || customer.leadStatuses.includes(leadStatus);
      const operatorMatch = !operator || customer.operators.includes(operator);
      return (!q || text.includes(q)) && channelMatch && (!tag || customer.tags.includes(tag)) && leadMatch && operatorMatch;
    }).sort((a, b) => String(b.lastInteractionAt || '').localeCompare(String(a.lastInteractionAt || '')));
    return send(res, 200, customers);
  }
  if (req.method === 'POST' && url.pathname === '/api/customers') {
    const { data } = await parseBody(req);
    const name = String(data.name || data.displayName || '').trim().slice(0, 160);
    if (!name) return send(res, 400, { error: 'customer_name_required' });
    return send(res, 201, mutate((current) => {
      normalizeCustomerState(current);
      const email = normalizeEmail(data.email); const phone = normalizePhone(data.phone);
      const match = resolveCustomer(current, { tenantId, email, phone });
      if (match.status === 'confirmed') return { ...match.customer, created: false, existing: true };
      const contact = { id: helpers.id('contact'), tenantId, name, email, phone, waId: null, tags: Array.isArray(data.tags) ? data.tags.slice(0, 20) : [], identities: [], createdAt: helpers.now(), lastInteractionAt: helpers.now() };
      current.contacts.push(contact);
      const customer = ensureCustomer(current, contact);
      if (email) customer.emails.push({ value: email, source: 'dashboard', status: 'declared', messageId: null, observedAt: helpers.now() });
      if (phone) customer.phones.push({ value: phone, source: 'dashboard', status: 'declared', messageId: null, observedAt: helpers.now() });
      current.crmEvents.push({ id: helpers.id('crm'), type: 'customer.created', tenantId, customerId: customer.id, actor: 'dashboard', createdAt: helpers.now() });
      return { ...customer, created: true };
    }));
  }
  const customerMatch = url.pathname.match(/^\/api\/customers\/([^/]+)$/);
  if (req.method === 'GET' && customerMatch) {
    const customer = state.customers.find((item) => item.id === customerMatch[1] && item.tenantId === tenantId);
    if (!customer) return send(res, 404, { error: 'customer_not_found' });
    return send(res, 200, customerView(state, customer));
  }
  if (req.method === 'PUT' && customerMatch) {
    const { data } = await parseBody(req);
    return send(res, 200, mutate((current) => {
      const customer = current.customers.find((item) => item.id === customerMatch[1] && item.tenantId === tenantId);
      if (!customer) return null;
      const contact = current.contacts.find((item) => customer.contactIds?.includes(item.id));
      if (data.name !== undefined || data.displayName !== undefined) { customer.displayName = String(data.displayName || data.name || '').trim().slice(0, 160); if (contact) contact.name = customer.displayName; }
      if (data.email !== undefined) { const email = normalizeEmail(data.email); if (email) customer.emails = [{ value: email, source: 'dashboard', status: 'declared', messageId: null, observedAt: helpers.now() }, ...(customer.emails || []).filter((item) => item.value !== email)]; }
      if (data.phone !== undefined) { const phone = normalizePhone(data.phone); if (phone) customer.phones = [{ value: phone, source: 'dashboard', status: 'declared', messageId: null, observedAt: helpers.now() }, ...(customer.phones || []).filter((item) => item.value !== phone)]; }
      if (Array.isArray(data.tags)) { customer.tags = [...new Set(data.tags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 30))]; if (contact) contact.tags = [...customer.tags]; }
      if (Array.isArray(data.preferences)) customer.preferences = [...new Set(data.preferences.map((value) => String(value).trim()).filter(Boolean).slice(0, 50))];
      customer.updatedAt = helpers.now(); current.crmEvents.push({ id: helpers.id('crm'), type: 'customer.updated', tenantId, customerId: customer.id, actor: 'dashboard', createdAt: helpers.now() });
      return customerView(current, customer);
    }));
  }
  if (req.method === 'POST' && customerMatch) {
    const { data } = await parseBody(req);
    return send(res, 200, mutate((current) => {
      const customer = current.customers.find((item) => item.id === customerMatch[1] && item.tenantId === tenantId);
      if (!customer) return null;
      if (data.action === 'link-identity') return linkIdentity(current, customer.id, data, 'dashboard');
      if (data.action === 'unlink-identity') return unlinkIdentity(current, customer.id, data.channel, data.externalUserId, 'dashboard');
      if (data.action === 'add-tag' && data.tag) { customer.tags = [...new Set([...(customer.tags || []), String(data.tag).trim().slice(0, 40)])]; return customer; }
      if (data.action === 'remove-tag' && data.tag) { customer.tags = (customer.tags || []).filter((tag) => tag !== data.tag); return customer; }
      if (data.action === 'add-note' && String(data.text || '').trim()) { current.notes.push({ id: helpers.id('note'), tenantId, customerId: customer.id, author: data.author || 'Administrador', text: String(data.text).trim().slice(0, 2000), createdAt: helpers.now() }); return customerView(current, customer); }
      if (data.action === 'create-lead') { const existing = current.leads.find((lead) => lead.tenantId === tenantId && lead.contactId && customer.contactIds?.includes(lead.contactId) && !['converted', 'lost'].includes(lead.status)); if (existing) return existing; const lead = { id: helpers.id('lead'), tenantId, customerId: customer.id, contactId: customer.contactIds?.[0] || null, conversationId: data.conversationId || null, channel: data.channel || null, products: Array.isArray(data.products) ? data.products.slice(0, 30) : [], categories: Array.isArray(data.categories) ? data.categories.slice(0, 20) : [], sizes: Array.isArray(data.sizes) ? data.sizes.slice(0, 10) : [], colors: Array.isArray(data.colors) ? data.colors.slice(0, 10) : [], intent: data.intent || 'interest', status: 'new', assignedTo: data.assignedTo || null, notes: String(data.notes || '').slice(0, 2000), createdAt: helpers.now(), updatedAt: helpers.now() }; current.leads.push(lead); current.crmEvents.push({ id: helpers.id('crm'), type: 'lead.created', tenantId, customerId: customer.id, leadId: lead.id, createdAt: helpers.now() }); return lead; }
      throw new Error('unsupported_customer_action');
    }));
  }
  if (req.method === 'GET' && url.pathname === '/api/crm/duplicates') {
    normalizeCustomerState(state); const buckets = new Map();
    for (const customer of state.customers.filter((item) => item.tenantId === tenantId)) for (const key of [...(customer.emails || []).map((item) => `email:${item.value}`), ...(customer.phones || []).map((item) => `phone:${item.value}`)]) { const list = buckets.get(key) || []; list.push(customer.id); buckets.set(key, list); }
    return send(res, 200, [...buckets.entries()].filter(([, ids]) => new Set(ids).size > 1).map(([key, ids]) => ({ key, customerIds: [...new Set(ids)], status: 'review' })));
  }
  if (req.method === 'GET' && url.pathname === '/api/commercial-metrics') {
    normalizeOpportunityState(state);
    return send(res, 200, getCommercialMetrics(state, tenantId));
  }
  if (req.method === 'GET' && url.pathname === '/api/automation-metrics') { runAutomationCycle(tenantId); return send(res, 200, automationMetrics(loadState(), tenantId)); }
  if (req.method === 'GET' && url.pathname === '/api/automations') {
    runAutomationCycle(tenantId);
    const current = loadState();
    return send(res, 200, current.automations.filter((item) => item.tenantId === tenantId).map((rule) => ({ ...rule, executions: current.automationExecutions.filter((item) => item.ruleId === rule.id).slice(-20).reverse() })));
  }
  if (req.method === 'POST' && url.pathname === '/api/automations') { const { data } = await parseBody(req); return send(res, 201, mutate((current) => createAutomation(current, { ...data, tenantId }))); }
  if (req.method === 'GET' && url.pathname === '/api/automation-executions') { const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 100))); return send(res, 200, loadState().automationExecutions.filter((item) => item.tenantId === tenantId).slice(-limit).reverse()); }
  if (req.method === 'GET' && url.pathname === '/api/automation-jobs') { return send(res, 200, loadState().automationJobs.filter((item) => item.tenantId === tenantId).sort((a, b) => String(a.runAt).localeCompare(String(b.runAt)))); }
  if (req.method === 'GET' && url.pathname === '/api/message-templates') { return send(res, 200, loadState().messageTemplates.filter((item) => item.tenantId === tenantId)); }
  if (req.method === 'POST' && url.pathname === '/api/message-templates') { const { data } = await parseBody(req); return send(res, 201, mutate((current) => createTemplate(current, { ...data, tenantId }))); }
  const templateMatch = url.pathname.match(/^\/api\/message-templates\/([^/]+)$/);
  if (req.method === 'PUT' && templateMatch) { const { data } = await parseBody(req); const result = mutate((current) => updateTemplate(current, templateMatch[1], tenantId, data)); return result ? send(res, 200, result) : send(res, 404, { error: 'template_not_found' }); }
  const automationMatch = url.pathname.match(/^\/api\/automations\/([^/]+)$/);
  const automationActionMatch = url.pathname.match(/^\/api\/automations\/([^/]+)\/(duplicate|test|activate|deactivate)$/);
  if (req.method === 'PUT' && automationMatch) { const { data } = await parseBody(req); const result = mutate((current) => updateAutomation(current, automationMatch[1], tenantId, data)); return result ? send(res, 200, result) : send(res, 404, { error: 'automation_not_found' }); }
  if (req.method === 'DELETE' && automationMatch) { const deleted = mutate((current) => deleteAutomation(current, automationMatch[1], tenantId)); return deleted ? send(res, 200, { deleted: true }) : send(res, 404, { error: 'automation_not_found' }); }
  if (req.method === 'POST' && automationActionMatch) {
    const [, automationId, action] = automationActionMatch;
    if (action === 'duplicate') return send(res, 201, mutate((current) => duplicateAutomation(current, automationId, tenantId)));
    if (action === 'activate' || action === 'deactivate') { const result = mutate((current) => updateAutomation(current, automationId, tenantId, { status: action === 'activate' ? 'active' : 'inactive' })); return result ? send(res, 200, result) : send(res, 404, { error: 'automation_not_found' }); }
    const { data } = await parseBody(req); const current = loadState(); const rule = current.automations.find((item) => item.id === automationId && item.tenantId === tenantId); if (!rule) return send(res, 404, { error: 'automation_not_found' }); const event = { id: `test:${helpers.id('event')}`, type: data.eventType || rule.trigger.type, tenantId, payload: data.payload || {}, automationDepth: 0, createdAt: helpers.now() }; const previewState = JSON.parse(JSON.stringify(current)); const previewRule = previewState.automations.find((item) => item.id === automationId); const preview = executeAutomation(previewState, previewRule, event, { dryRun: true }); return send(res, 200, { rule, event, preview });
  }
  const automationJobMatch = url.pathname.match(/^\/api\/automation-jobs\/([^/]+)\/cancel$/);
  if (req.method === 'POST' && automationJobMatch) { const result = mutate((current) => cancelAutomationJob(current, automationJobMatch[1], tenantId)); return result ? send(res, 200, result) : send(res, 404, { error: 'automation_job_not_found' }); }
  if (req.method === 'POST' && url.pathname === '/api/automation-cycle') { const { data } = await parseBody(req).catch(() => ({ data: {} })); return send(res, 200, { executions: runAutomationCycle(tenantId, { dryRun: data.dryRun === true }) }); }
  if (req.method === 'GET' && url.pathname === '/api/semantic-metrics') return send(res, 200, semanticMetrics(loadState(), tenantId));
  if (req.method === 'GET' && url.pathname === '/api/semantic-synonyms') { const current = loadState(); ensureSemanticState(current, tenantId); return send(res, 200, current.semanticSynonyms.filter((item) => item.tenantId === tenantId)); }
  if (req.method === 'POST' && url.pathname === '/api/semantic-synonyms') { const { data } = await parseBody(req); return send(res, 201, mutate((current) => upsertSemanticSynonym(current, { ...data, tenantId }))); }
  if (req.method === 'PUT' && url.pathname === '/api/semantic-synonyms') { const { data } = await parseBody(req); return send(res, 200, mutate((current) => upsertSemanticSynonym(current, { ...data, tenantId }))); }
  if (req.method === 'GET' && url.pathname === '/api/semantic-catalog/export') return send(res, 200, exportSemanticCatalog(loadState(), tenantId), { 'Content-Disposition': 'attachment; filename="semantic-catalog.json"' });
  if (req.method === 'GET' && url.pathname === '/api/semantic-catalog') { const current = loadState(); return send(res, 200, listSemanticProducts(current, tenantId, { search: url.searchParams.get('search') || '', category: url.searchParams.get('category') || '', family: url.searchParams.get('family') || '', status: url.searchParams.get('status') || '' })); }
  if (req.method === 'POST' && url.pathname === '/api/semantic-reviews/import') { const { data } = await parseBody(req); return send(res, 200, mutate((current) => importSemanticReviews(current, tenantId, Array.isArray(data.reviews) ? data.reviews : [], data.reviewer || 'dashboard'))); }
  if (req.method === 'POST' && url.pathname === '/api/semantic-recommendations') { const { data } = await parseBody(req); const current = loadState(); const products = Array.isArray(data.products) ? data.products : []; return send(res, 200, { query: interpretSemanticQuery(data.text || ''), ...compareSemanticProducts(current, products, data.text || '', { tenantId, limit: Number(data.limit || 4) }) }); }
  if (req.method === 'GET' && url.pathname === '/api/woocommerce/sync-status') return send(res, 200, wooSyncStatus(loadState(), tenantId));
  if (req.method === 'GET' && url.pathname === '/api/woocommerce/catalog-integrity') { const current = loadState(); ensureSemanticState(current, tenantId); return send(res, 200, commerceCatalogIntegrity(current, tenantId)); }
  if (req.method === 'POST' && url.pathname === '/api/woocommerce/sync-fixtures') {
    const { data } = await parseBody(req); if (data.production === true) return send(res, 403, { error: 'production_fixture_blocked' });
    try { return send(res, 200, mutate((current) => syncWooFixtures(current, { ...data, tenantId, source: data.source || 'fixture' }))); } catch (error) { return send(res, 400, { error: error.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/api/woocommerce/sync') {
    const { data } = await parseBody(req).catch(() => ({ data: {} })); if (data.allowExternalRead !== true) return send(res, 409, { error: 'external_read_requires_explicit_opt_in' });
    try {
      const candidate = loadState();
      const run = await syncWooCommerceApi(candidate, { tenantId, entities: data.entities, perPage: data.perPage, modifiedAfter: data.modifiedAfter });
      const entityArrays = ['wooProducts', 'wooVariations', 'wooCategories', 'wooAttributes', 'wooCustomers', 'wooOrders', 'wooSyncRuns', 'wooSyncCursors', 'commerceEvents', 'crmEvents'];
      return send(res, 200, mutate((current) => { for (const key of entityArrays) current[key] = [...(current[key] || []).filter((item) => item.tenantId !== tenantId), ...(candidate[key] || []).filter((item) => item.tenantId === tenantId)]; return run; }));
    } catch (error) { return send(res, 502, { error: error.message }); }
  }
  if (req.method === 'GET' && url.pathname === '/api/shipping/rules') return send(res, 200, loadState().shippingRules.filter((item) => item.tenantId === tenantId));
  if (req.method === 'GET' && url.pathname === '/api/shipping/metrics') return send(res, 200, shippingMetrics(loadState(), tenantId));
  if (req.method === 'POST' && url.pathname === '/api/shipping/rules/import') { const { data } = await parseBody(req); try { return send(res, 200, mutate((current) => importShippingRules(current, { ...data, tenantId, rules: data.rules || data.rows || [] }))); } catch (error) { return send(res, 400, { error: error.message }); } }
  if (req.method === 'POST' && url.pathname === '/api/shipping/quote') { const { data } = await parseBody(req); return send(res, 200, mutate((current) => calculateShippingQuote(current, { ...data, tenantId }))); }
  if (req.method === 'GET' && url.pathname === '/api/commerce/workflows') return send(res, 200, workflowCatalog());
  if (req.method === 'GET' && url.pathname === '/api/commerce/executions') return send(res, 200, loadState().commerceExecutions.filter((item) => item.tenantId === tenantId).slice(-30).reverse());
  const commerceWorkflowMatch = url.pathname.match(/^\/api\/commerce\/workflows\/([^/]+)\/run$/);
  if (req.method === 'POST' && commerceWorkflowMatch) {
    try {
      const execution = await runCommerceWorkflow({ state, tenantId, workflowId: commerceWorkflowMatch[1], turn: (input) => runPlaygroundTurn({ data: input }), shippingQuote: (input) => mutate((current) => calculateShippingQuote(current, input)), automationCycle: (id) => runAutomationCycle(id), appendEvent: (type, payload, options) => mutate((current) => appendAutomationEvent(current, type, payload, options)) });
      const persisted = mutate((current) => { current.commerceExecutions ||= []; current.commerceExecutions.push(execution); return execution; });
      return send(res, 200, persisted);
    } catch (error) { return send(res, 400, { error: error.message }); }
  }
  const semanticMatch = url.pathname.match(/^\/api\/semantic-catalog\/([^/]+)$/);
  if (req.method === 'GET' && semanticMatch) { const current = loadState(); const item = getSemanticProduct(current, semanticMatch[1], tenantId); return item ? send(res, 200, item) : send(res, 404, { error: 'semantic_product_not_found' }); }
  const semanticAttributeMatch = url.pathname.match(/^\/api\/semantic-catalog\/([^/]+)\/attributes\/([^/]+)$/);
  if (req.method === 'PUT' && semanticAttributeMatch) { const { data } = await parseBody(req); if (!SEMANTIC_ATTRIBUTES.includes(semanticAttributeMatch[2]) || (data.status && !SEMANTIC_STATUSES.includes(data.status))) return send(res, 400, { error: 'semantic_attribute_invalid' }); const result = mutate((current) => updateSemanticAttribute(current, semanticAttributeMatch[1], semanticAttributeMatch[2], { ...data, tenantId }, data.reviewedBy || 'dashboard')); return result ? send(res, 200, result) : send(res, 404, { error: 'semantic_product_not_found' }); }
  if (req.method === 'GET' && url.pathname === '/api/opportunities') {
    normalizeOpportunityState(state);
    const q = String(url.searchParams.get('q') || '').toLowerCase();
    const stage = url.searchParams.get('stage') || '';
    const channel = url.searchParams.get('channel') || '';
    const assignedTo = url.searchParams.get('operator') || '';
    const priority = url.searchParams.get('priority') || '';
    const from = url.searchParams.get('from') || '';
    const to = url.searchParams.get('to') || '';
    const opportunities = state.opportunities.filter((item) => item.tenantId === tenantId).map((item) => opportunityView(state, item)).filter((item) => {
      const text = `${item.customer?.displayName || ''} ${(item.productRefs || []).map((ref) => ref.name || '').join(' ')} ${item.nextAction || ''} ${item.result || ''}`.toLowerCase();
      return (!q || text.includes(q)) && (!stage || item.stage === stage) && (!channel || item.channel === channel) && (!assignedTo || item.assignedTo === assignedTo) && (!priority || item.priority === priority) && (!from || String(item.updatedAt || '') >= from) && (!to || String(item.updatedAt || '') <= `${to}T23:59:59.999Z`);
    }).sort((a, b) => String(b.lastActivityAt || b.updatedAt || '').localeCompare(String(a.lastActivityAt || a.updatedAt || '')));
    return send(res, 200, opportunities);
  }
  if (req.method === 'POST' && url.pathname === '/api/opportunities') {
    const { data } = await parseBody(req);
    return send(res, 201, mutate((current) => { normalizeOpportunityState(current); const result = createOpportunity(current, { ...data, tenantId }); return opportunityView(current, result.opportunity); }));
  }
  const opportunityMatch = url.pathname.match(/^\/api\/opportunities\/([^/]+)$/);
  if (req.method === 'GET' && opportunityMatch) {
    normalizeOpportunityState(state);
    const opportunity = getOpportunity(state, opportunityMatch[1], tenantId);
    return opportunity ? send(res, 200, opportunityView(state, opportunity)) : send(res, 404, { error: 'opportunity_not_found' });
  }
  if (req.method === 'PUT' && opportunityMatch) {
    const { data } = await parseBody(req);
    const result = mutate((current) => { normalizeOpportunityState(current); const opportunity = updateOpportunity(current, opportunityMatch[1], tenantId, data); return opportunity ? opportunityView(current, opportunity) : null; });
    return result ? send(res, 200, result) : send(res, 404, { error: 'opportunity_not_found' });
  }
  if (req.method === 'POST' && opportunityMatch) {
    const { data } = await parseBody(req);
    if (data.action === 'convert') {
      const result = mutate((current) => { normalizeOpportunityState(current); return convertOpportunity(current, opportunityMatch[1], tenantId, String(data.orderId || '')); });
      return result.ok ? send(res, 200, result) : send(res, 409, result);
    }
    if (data.action === 'recover') {
      const result = mutate((current) => { const opportunity = updateOpportunity(current, opportunityMatch[1], tenantId, { stage: 'follow_up', nextAction: data.nextAction || 'Retomar contacto', nextActionAt: data.nextActionAt || null, result: null }); return opportunity ? opportunityView(current, opportunity) : null; });
      return result ? send(res, 200, result) : send(res, 404, { error: 'opportunity_not_found' });
    }
    return send(res, 400, { error: 'unsupported_opportunity_action' });
  }
  if (req.method === 'GET' && url.pathname === '/api/tasks') {
    const q = String(url.searchParams.get('q') || '').toLowerCase(); const status = url.searchParams.get('status') || ''; const assignedTo = url.searchParams.get('operator') || ''; const onlyOverdue = url.searchParams.get('overdue') === 'true';
    const tasks = state.tasks.filter((item) => item.tenantId === tenantId).map(taskView).filter((item) => (!status || item.status === status) && (!assignedTo || item.assignedTo === assignedTo) && (!onlyOverdue || item.overdue) && (!q || `${item.title} ${item.description}`.toLowerCase().includes(q))).sort((a, b) => String(a.dueAt || '9999').localeCompare(String(b.dueAt || '9999')));
    return send(res, 200, tasks);
  }
  if (req.method === 'POST' && url.pathname === '/api/tasks') {
    const { data } = await parseBody(req);
    if (!String(data.title || '').trim()) return send(res, 400, { error: 'task_title_required' });
    return send(res, 201, mutate((current) => createTask(current, { ...data, tenantId })));
  }
  const taskMatch = url.pathname.match(/^\/api\/tasks\/([^/]+)$/);
  if (req.method === 'PUT' && taskMatch) {
    const { data } = await parseBody(req);
    const result = mutate((current) => updateTask(current, taskMatch[1], tenantId, data));
    return result ? send(res, 200, result) : send(res, 404, { error: 'task_not_found' });
  }
  if (req.method === 'GET' && url.pathname === '/api/products') return send(res, 200, [...await searchStorefrontProducts('', { limit: 40, includeVariants: false }), ...state.products.filter((item) => item.tenantId === tenantId && item.source === 'dashboard')]);
  if (req.method === 'GET' && url.pathname === '/api/operators') return send(res, 200, [{ id: 'perkor-admin', name: 'Administrador', role: 'admin' }]);
  if (req.method === 'POST' && url.pathname === '/api/products') { const { data } = await parseBody(req); return send(res, 201, mutate((current) => { const product = { id: helpers.id('prod'), tenantId, name: data.name, slug: data.slug || String(data.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-'), category: data.category || 'General', price: Number(data.price || 0), currency: 'ARS', stockStatus: data.stockStatus || 'consultar', sizes: data.sizes || [], description: data.description || '', source: 'dashboard', url: data.url || '' }; current.products.push(product); return product; })); }
  if (req.method === 'GET' && url.pathname === '/api/knowledge') return send(res, 200, state.knowledge.filter((item) => item.tenantId === tenantId));
  if (req.method === 'POST' && url.pathname === '/api/knowledge') {
    const { data } = await parseBody(req);
    let input;
    try { input = validateKnowledgeInput({ ...data, status: data.status || 'draft' }); } catch (error) { return send(res, 400, { error: error.message }); }
    return send(res, 201, mutate((current) => { const item = { id: helpers.id('kb'), tenantId, ...input, updatedAt: helpers.now() }; current.knowledge.push(item); recordKnowledgeHistory(current, item, 'created'); current.audit ||= []; current.audit.push({ id: helpers.id('audit'), tenantId, action: 'knowledge_created', knowledgeId: item.id, actor: 'dashboard', createdAt: item.updatedAt }); return item; }));
  }
  const knowledgeMatch = url.pathname.match(/^\/api\/knowledge\/([^/]+)$/);
  if (knowledgeMatch && req.method === 'GET') {
    const item = state.knowledge.find((entry) => entry.id === knowledgeMatch[1] && entry.tenantId === tenantId);
    return item ? send(res, 200, item) : send(res, 404, { error: 'knowledge_not_found' });
  }
  if (knowledgeMatch && req.method === 'PUT') {
    const { data } = await parseBody(req);
    const currentItem = state.knowledge.find((entry) => entry.id === knowledgeMatch[1] && entry.tenantId === tenantId);
    if (!currentItem) return send(res, 404, { error: 'knowledge_not_found' });
    if (data.updatedAt && data.updatedAt !== currentItem.updatedAt) return send(res, 409, { error: 'knowledge_conflict', current: currentItem });
    let input;
    try { input = validateKnowledgeInput(data, { partial: true }); } catch (error) { return send(res, 400, { error: error.message }); }
    return send(res, 200, mutate((current) => { const item = current.knowledge.find((entry) => entry.id === knowledgeMatch[1] && entry.tenantId === tenantId); const previous = { ...item }; Object.assign(item, input, { updatedAt: helpers.now() }); recordKnowledgeHistory(current, item, 'updated'); current.audit ||= []; current.audit.push({ id: helpers.id('audit'), tenantId, action: 'knowledge_updated', knowledgeId: item.id, changed: Object.keys(input), actor: 'dashboard', createdAt: item.updatedAt }); return { ...item, previousUpdatedAt: previous.updatedAt }; }));
  }
  const knowledgeHistoryMatch = url.pathname.match(/^\/api\/knowledge\/([^/]+)\/history$/);
  if (knowledgeHistoryMatch && req.method === 'GET') {
    const item = state.knowledge.find((entry) => entry.id === knowledgeHistoryMatch[1] && entry.tenantId === tenantId);
    if (!item) return send(res, 404, { error: 'knowledge_not_found' });
    return send(res, 200, state.knowledgeHistory.filter((entry) => entry.tenantId === tenantId && entry.knowledgeId === item.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  }
  if (req.method === 'GET' && url.pathname === '/api/leads') {
    const q = String(url.searchParams.get('q') || '').toLowerCase(); const status = url.searchParams.get('status') || ''; const assignedTo = url.searchParams.get('operator') || '';
    return send(res, 200, state.leads.filter((item) => item.tenantId === tenantId).map((lead) => ({ ...lead, customer: state.customers.find((item) => item.id === lead.customerId) || state.customers.find((item) => item.contactIds?.includes(lead.contactId)), contact: state.contacts.find((item) => item.id === lead.contactId && item.tenantId === tenantId) })).filter((lead) => (!status || lead.status === status) && (!assignedTo || lead.assignedTo === assignedTo) && (!q || `${lead.contact?.name || ''} ${(lead.products || []).join(' ')} ${(lead.categories || []).join(' ')} ${lead.notes || ''}`.toLowerCase().includes(q))).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))));
  }
  if (req.method === 'POST' && url.pathname === '/api/leads') {
    const { data } = await parseBody(req); const customer = state.customers.find((item) => item.id === data.customerId && item.tenantId === tenantId); if (!customer) return send(res, 400, { error: 'customer_required' });
    return send(res, 201, mutate((current) => { const duplicate = current.leads.find((lead) => lead.tenantId === tenantId && lead.customerId === customer.id && lead.conversationId === (data.conversationId || null) && !['converted', 'lost'].includes(lead.status)); if (duplicate) return duplicate; const lead = { id: helpers.id('lead'), tenantId, customerId: customer.id, contactId: customer.contactIds?.[0] || null, conversationId: data.conversationId || null, channel: data.channel || null, products: Array.isArray(data.products) ? data.products.slice(0, 30) : [], categories: Array.isArray(data.categories) ? data.categories.slice(0, 20) : [], sizes: Array.isArray(data.sizes) ? data.sizes.slice(0, 10) : [], colors: Array.isArray(data.colors) ? data.colors.slice(0, 10) : [], intent: String(data.intent || 'interest').slice(0, 80), status: LEAD_PIPELINE.includes(data.status) ? data.status : 'new', assignedTo: data.assignedTo || null, notes: String(data.notes || '').slice(0, 2000), createdAt: helpers.now(), updatedAt: helpers.now() }; current.leads.push(lead); current.crmEvents.push({ id: helpers.id('crm'), type: 'lead.created', tenantId, customerId: customer.id, leadId: lead.id, createdAt: helpers.now() }); return lead; }));
  }
  const leadMatch = url.pathname.match(/^\/api\/leads\/([^/]+)$/);
  if (req.method === 'PUT' && leadMatch) {
    const { data } = await parseBody(req); return send(res, 200, mutate((current) => { const lead = current.leads.find((item) => item.id === leadMatch[1] && item.tenantId === tenantId); if (!lead) return null; if (data.status !== undefined && LEAD_PIPELINE.includes(data.status)) { lead.status = data.status; const opportunity = current.opportunities.find((item) => item.leadId === lead.id && item.tenantId === tenantId); if (opportunity) updateOpportunity(current, opportunity.id, tenantId, { stage: data.status }); if (data.status === 'converted') current.crmEvents.push({ id: helpers.id('crm'), type: 'lead.converted', tenantId, leadId: lead.id, customerId: lead.customerId, createdAt: helpers.now() }); } if (data.assignedTo !== undefined) { lead.assignedTo = data.assignedTo || null; const opportunity = current.opportunities.find((item) => item.leadId === lead.id && item.tenantId === tenantId); if (opportunity) opportunity.assignedTo = lead.assignedTo; } if (data.notes !== undefined) lead.notes = String(data.notes).slice(0, 2000); if (Array.isArray(data.products)) lead.products = data.products.slice(0, 30); lead.updatedAt = helpers.now(); current.crmEvents.push({ id: helpers.id('crm'), type: 'lead.updated', tenantId, leadId: lead.id, customerId: lead.customerId, createdAt: helpers.now() }); return lead; }));
  }
  if (req.method === 'GET' && url.pathname === '/api/settings') return send(res, 200, state.settings[tenantId]);
  if (req.method === 'GET' && url.pathname === '/api/settings/history') return send(res, 200, state.settingsHistory.filter((item) => item.tenantId === tenantId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  if (req.method === 'PUT' && url.pathname === '/api/settings') { const { data } = await parseBody(req); let updates; try { updates = validateEditableSettings(data); } catch { return send(res, 400, { error: 'invalid_settings' }); } return send(res, 200, mutate((current) => { current.settings[tenantId] = { ...current.settings[tenantId], ...updates, updatedAt: helpers.now() }; return current.settings[tenantId]; })); }
  if (req.method === 'POST' && url.pathname === '/api/settings/versions') {
    const { data } = await parseBody(req); let updates;
    try { updates = validateEditableSettings(data.settings || data); } catch { return send(res, 400, { error: 'invalid_settings' }); }
    return send(res, 201, mutate((current) => {
      const createdAt = helpers.now(); const id = helpers.id('settings'); const snapshot = { ...current.settings[tenantId], ...updates, updatedAt: createdAt };
      const version = { id, tenantId, label: String(data.label || `Versión ${new Date(createdAt).toLocaleString('es-AR')}`).slice(0, 120), status: data.activate === false ? 'draft' : 'active', settings: snapshot, createdAt, createdBy: 'dashboard' };
      if (data.activate !== false) for (const previous of current.settingsHistory.filter((item) => item.tenantId === tenantId && item.status === 'active')) previous.status = 'archived';
      current.settingsHistory.push(version);
      if (data.activate !== false) current.settings[tenantId] = { ...snapshot, activeVersionId: id };
      return version;
    }));
  }
  if (req.method === 'POST' && url.pathname === '/api/settings/restore') {
    const { data } = await parseBody(req); const version = state.settingsHistory.find((item) => item.id === data.versionId && item.tenantId === tenantId);
    if (!version) return send(res, 404, { error: 'settings_version_not_found' });
    return send(res, 200, mutate((current) => { for (const previous of current.settingsHistory.filter((item) => item.tenantId === tenantId && item.status === 'active')) previous.status = 'archived'; const restored = current.settingsHistory.find((item) => item.id === version.id); if (restored) restored.status = 'active'; current.settings[tenantId] = { ...version.settings, activeVersionId: version.id, updatedAt: helpers.now() }; return current.settings[tenantId]; }));
  }
  if (req.method === 'GET' && url.pathname === '/api/playground/scenarios') return send(res, 200, state.playgroundScenarios.filter((item) => item.tenantId === tenantId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
  if (req.method === 'POST' && url.pathname === '/api/playground/scenarios') {
    const { data } = await parseBody(req); const messages = Array.isArray(data.messages) ? data.messages.map((item) => ({ text: String(item.text || '').trim().slice(0, 2_000), channel: String(item.channel || 'simulator') })).filter((item) => item.text).slice(0, 50) : [];
    if (!String(data.name || '').trim() || !messages.length) return send(res, 400, { error: 'scenario_name_and_messages_required' });
    return send(res, 201, mutate((current) => { const scenario = { id: helpers.id('scenario'), tenantId, name: String(data.name).trim().slice(0, 120), description: String(data.description || '').trim().slice(0, 500), messages, createdAt: helpers.now(), updatedAt: helpers.now() }; current.playgroundScenarios.push(scenario); return scenario; }));
  }
  const scenarioRunMatch = url.pathname.match(/^\/api\/playground\/scenarios\/([^/]+)\/run$/);
  if (req.method === 'POST' && scenarioRunMatch) {
    const scenario = state.playgroundScenarios.find((item) => item.id === scenarioRunMatch[1] && item.tenantId === tenantId);
    if (!scenario) return send(res, 404, { error: 'scenario_not_found' });
    const { data } = await parseBody(req); const sessionId = String(data.sessionId || `scenario:${scenario.id}:${Date.now()}`).slice(0, 160); const results = []; const initialExecutionIds = new Set(loadState().automationExecutions.filter((item) => item.tenantId === tenantId).map((item) => item.id));
    try {
      for (const item of scenario.messages) results.push(await runPlaygroundTurn({ data: { ...item, sessionId, name: data.name || 'Cliente de escenario' } }));
      const actions = [];
      const conversationId = results.at(-1)?.conversationId;
      if (conversationId) for (const action of scenario.actions || []) {
        const current = loadState();
        const conversation = current.conversations.find((item) => item.id === conversationId && item.tenantId === tenantId);
        const customer = current.customers.find((item) => item.contactIds?.includes(conversation?.contactId) && item.tenantId === tenantId);
        const opportunity = current.opportunities.find((item) => item.conversationId === conversationId && item.tenantId === tenantId) || current.opportunities.find((item) => item.customerId === customer?.id && item.tenantId === tenantId && !['converted', 'lost'].includes(item.stage));
        if (action.type === 'create_task') actions.push(mutate((state) => createTask(state, { tenantId, customerId: customer?.id || null, opportunityId: opportunity?.id || null, conversationId, type: action.taskType, title: action.title, dueAt: action.dueAt || null })));
        if (action.type === 'convert_fixture') actions.push(mutate((state) => { normalizeOpportunityState(state); const order = state.orderFixtures.find((item) => item.id === action.orderId && item.tenantId === tenantId && item.authorized === true); let target = state.opportunities.find((item) => item.id === opportunity?.id && item.customerId === order?.customerId); if (!target && order) target = createOpportunity(state, { tenantId, customerId: order.customerId, conversationId, channel: 'simulator', products: order.products || [] }).opportunity; return target ? convertOpportunity(state, target.id, tenantId, action.orderId) : { ok: false, error: 'verified_order_required' }; }));
        if (action.type === 'mark_lost' && opportunity) actions.push(mutate((state) => updateOpportunity(state, opportunity.id, tenantId, { stage: 'lost', result: action.result || 'Sin compra' })));
        if (action.type === 'automation_cycle') actions.push({ type: action.type, executions: runAutomationCycle(tenantId).map((item) => ({ id: item.id, ruleId: item.ruleId, eventId: item.eventId, status: item.status })) });
        if (action.type === 'emit_event') {
          const emitted = mutate((state) => appendAutomationEvent(state, action.eventType, { ...(action.payload || {}), conversationId, customerId: customer?.id || null, opportunityId: opportunity?.id || null }, { tenantId, entityType: action.entityType || null, entityId: action.entityId || null, source: 'playground', eventId: action.eventId || null }));
          const executions = runAutomationCycle(tenantId);
          actions.push({ type: action.type, event: emitted, executions: executions.map((item) => ({ id: item.id, ruleId: item.ruleId, eventId: item.eventId, status: item.status })) });
        }
        if (action.type === 'create_overdue_task') {
          const task = mutate((state) => { const created = createTask(state, { tenantId, customerId: customer?.id || null, opportunityId: opportunity?.id || null, conversationId, type: 'request_follow_up', title: 'Tarea fixture vencida', dueAt: '2020-01-01T00:00:00.000Z' }); normalizeOpportunityState(state); return created; });
          const executions = runAutomationCycle(tenantId);
          actions.push({ type: action.type, task, executions: executions.map((item) => ({ id: item.id, ruleId: item.ruleId, eventId: item.eventId, status: item.status })) });
        }
      }
      const finalState = loadState(); const conversation = finalState.conversations.find((item) => item.id === conversationId) || null; const persistedMessages = finalState.messages.filter((item) => item.conversationId === conversationId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); const messages = persistedMessages.length ? persistedMessages : (results.at(-1)?.messages || []); const automationExecutions = finalState.automationExecutions.filter((item) => item.tenantId === tenantId && !initialExecutionIds.has(item.id)).map((item) => ({ ...item, event: finalState.crmEvents.find((event) => event.id === item.eventId) || null }));
      return send(res, 200, { scenario, sessionId, results, actions, automationExecutions, conversation: conversation ? { ...conversation, messages } : null });
    } catch (error) { return send(res, 400, { error: error.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/api/playground/preview') {
    const { data } = await parseBody(req); let override;
    try { override = validateEditableSettings(data.settings || {}); } catch { return send(res, 400, { error: 'invalid_settings' }); }
    try { return send(res, 200, await runPlaygroundTurn({ data: { ...data, sessionId: `preview:${helpers.id('session')}` }, settingsOverride: override })); } catch (error) { return send(res, 400, { error: error.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/api/playground/compare') {
    const { data } = await parseBody(req); const text = String(data.text || '').trim(); const variants = Array.isArray(data.variants) ? data.variants.slice(0, 2) : [];
    if (!text || variants.length !== 2) return send(res, 400, { error: 'text_and_two_variants_required' });
    try { const results = []; for (const [index, variant] of variants.entries()) { const settings = validateEditableSettings(variant.settings || {}); const result = await runPlaygroundTurn({ data: { text, name: `Comparación ${index === 0 ? 'A' : 'B'}`, channel: 'webchat', sessionId: `compare:${helpers.id('session')}` }, settingsOverride: settings }); results.push({ name: String(variant.name || `Variante ${index + 1}`).slice(0, 80), reply: result.reply, provider: result.assistantMessage?.provider || null, toolCalls: result.assistantMessage?.toolCalls || [] }); } return send(res, 200, { text, results }); } catch (error) { return send(res, 400, { error: error.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/api/playground/evaluate') {
    const { data } = await parseBody(req); const scenario = state.playgroundScenarios.find((item) => item.id === data.scenarioId && item.tenantId === tenantId);
    if (!scenario) return send(res, 404, { error: 'scenario_not_found' });
    try { const run = await (async () => { const sessionId = `evaluation:${scenario.id}:${Date.now()}`; const results = []; for (const item of scenario.messages) results.push(await runPlaygroundTurn({ data: { ...item, sessionId, name: 'Evaluación local' } })); return results; })(); const checks = run.map((item) => ({ message: item.messages.findLast?.((message) => message.direction === 'inbound')?.text || '', pass: Boolean(item.reply) && !/undefined|null|wp-json|api\./i.test(item.reply), reply: item.reply })); return send(res, 200, { scenarioId: scenario.id, passed: checks.filter((item) => item.pass).length, total: checks.length, checks }); } catch (error) { return send(res, 400, { error: error.message }); }
  }
  if (req.method === 'POST' && url.pathname === '/api/playground/messages') {
    const { data } = await parseBody(req); let override = null;
    try { if (data.settings) override = validateEditableSettings(data.settings); } catch { return send(res, 400, { error: 'invalid_settings' }); }
    try { return send(res, 202, await runPlaygroundTurn({ data, settingsOverride: override })); } catch (error) { return send(res, 400, { error: error.message }); }
  }
  if (req.method === 'GET' && url.pathname === '/api/alerts') return send(res, 200, state.alerts.filter((item) => item.tenantId === tenantId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100));
  const alertMatch = url.pathname.match(/^\/api\/alerts\/([^/]+)\/ack$/);
  if (req.method === 'POST' && alertMatch) return send(res, 200, mutate((current) => { const alert = current.alerts.find((item) => item.id === alertMatch[1] && item.tenantId === tenantId); if (!alert) return null; alert.status = 'acknowledged'; alert.acknowledgedAt = helpers.now(); alert.acknowledgedBy = 'dashboard'; return alert; }));
  const feedbackMatch = url.pathname.match(/^\/api\/messages\/([^/]+)\/feedback$/);
  if (req.method === 'POST' && feedbackMatch) {
    const { data } = await parseBody(req); const message = state.messages.find((item) => item.id === feedbackMatch[1] && item.tenantId === tenantId);
    if (!message) return send(res, 404, { error: 'message_not_found' });
    return send(res, 201, mutate((current) => { const feedback = { id: helpers.id('feedback'), tenantId, conversationId: message.conversationId, messageId: message.id, rating: data.rating === 'positive' ? 'positive' : 'negative', category: String(data.category || 'quality').slice(0, 80), note: String(data.note || '').trim().slice(0, 2_000), correction: String(data.correction || '').trim().slice(0, 2_000), status: 'open', createdAt: helpers.now(), createdBy: 'dashboard' }; current.feedback.push(feedback); current.audit.push({ id: helpers.id('audit'), tenantId, conversationId: message.conversationId, action: 'message_feedback', actor: 'dashboard', reason: feedback.category, createdAt: feedback.createdAt }); return feedback; }));
  }
  if (req.method === 'GET' && url.pathname === '/api/feedback') return send(res, 200, state.feedback.filter((item) => item.tenantId === tenantId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  if (req.method === 'GET' && url.pathname === '/api/simulator/outbox') return send(res, 200, state.outbox.filter((item) => item.tenantId === tenantId).slice(-50).reverse());
  if (req.method === 'POST' && url.pathname === '/api/simulator/messages') { const { data } = await parseBody(req); const simulator = getChannelAdapter('simulator'); const result = simulator.ingest({ waId: data.waId || `54911${Date.now().toString().slice(-8)}`, name: data.name || 'Contacto simulador', text: String(data.text || '').trim(), messageId: data.messageId || helpers.id('sim') }); if (data.flush && !result.duplicate) await flushConversation(result.conversationId, tenantId); return send(res, 202, result); }
  if (req.method === 'GET' && url.pathname === '/api/search') return send(res, 200, { products: await searchProductsLive(tenantId, url.searchParams.get('q') || ''), knowledge: await searchKnowledgeLive(tenantId, url.searchParams.get('q') || '') });
  if (req.method === 'GET' && url.pathname === '/api/woocommerce/status') return send(res, 200, getWooCommerceDiagnostics());
  if (req.method === 'POST' && url.pathname === '/api/woocommerce/test') return send(res, 200, await testWooCommerceConnection());
  return send(res, 404, { error: 'not_found' });
}

async function webhook(req, res, url, channel) {
  const adapter = getChannelAdapter(channel);
  if (!adapter) return send(res, 404, { error: 'channel_not_found' });
  const origin = req.headers.origin || '';
  const cors = channel === 'webchat' && adapter.allowedOrigin(origin) ? { 'Access-Control-Allow-Origin': origin || '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' } : {};
  logWebhook({ channel, method: req.method, path: url.pathname, signaturePresent: Boolean(req.headers['x-hub-signature-256']), contentLength: Number(req.headers['content-length'] || 0) || null });
  if (req.method === 'OPTIONS' && channel === 'webchat') { if (!adapter.allowedOrigin(origin)) return send(res, 403, { error: 'origin_not_allowed' }); res.writeHead(204, cors); return res.end(); }
  if (req.method === 'GET') {
    const challenge = await adapter.verifyWebhook?.(url);
    logWebhook({ channel, method: req.method, result: challenge ? 'accepted' : 'rejected', reason: challenge ? 'challenge_verified' : 'invalid_verification', verifyTokenPresent: url.searchParams.has('hub.verify_token'), challengePresent: url.searchParams.has('hub.challenge') });
    return challenge ? res.end(challenge) : send(res, 403, { error: 'invalid_verification' }, cors);
  }
  if (req.method !== 'POST') { logWebhook({ channel, method: req.method, result: 'rejected', reason: 'method_not_allowed' }); return send(res, 405, { error: 'method_not_allowed' }); }
  let parsed;
  try { parsed = await parseBody(req); } catch (error) { logWebhook({ channel, method: req.method, result: 'rejected', reason: error.message === 'Invalid JSON' ? 'invalid_json' : 'payload_too_large' }); return send(res, 400, { error: error.message }); }
  const { raw, data } = parsed;
  const result = await adapter.receiveWebhook({ raw, payload: data, signature: req.headers['x-hub-signature-256'], origin, clientIp: req.socket.remoteAddress });
  if (!result.ok) { logWebhook({ channel, method: req.method, result: 'rejected', reason: result.error || 'adapter_rejected', status: result.status || 400 }); return send(res, result.status || 400, { error: result.error }, cors); }
  logWebhook({ channel, method: req.method, result: 'accepted', accepted: result.accepted || 0, duplicates: result.duplicates || 0, statuses: result.statuses || 0, ignored: result.ignored || 0, ignoredReasons: result.ignoredReasons || {}, identifierStats: result.identifierStats || {} });
  runAutomationCycle(config.tenantId);
  return send(res, 200, { received: true, ...result }, cors);
}

const handleRequest = (webhookOnly = false) => async (req, res) => {
  try {
    const url = jsonPath(req.url);
    if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, service: 'horizon-fit-assistant', webhookOnly });
    const webhookMatch = url.pathname.match(/^\/webhooks\/(whatsapp|instagram|messenger|webchat)$/);
    if (webhookMatch) return await webhook(req, res, url, webhookMatch[1]);
    if (webhookOnly) return send(res, 404, { error: 'webhook_only' });
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    let file = url.pathname === '/' ? path.join(PUBLIC_DIR, 'index.html') : safePath(url.pathname);
    if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC_DIR, 'index.html');
    const ext = path.extname(file); const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
  } catch (error) { console.error(JSON.stringify({ event: 'request_error', path: req.url, method: req.method, message: error.message, at: new Date().toISOString() })); send(res, 500, { error: error.message }); }
};

const startupConfig = getStartupConfigReport();
console.log(JSON.stringify({
  event: 'startup_config',
  precedence: startupConfig.precedence,
  whatsapp: startupConfig.whatsapp.ok ? 'ready' : 'incomplete',
  ai: startupConfig.ai.configured ? startupConfig.ai.provider : 'incomplete',
  auth: startupConfig.auth,
  missing: startupConfig.missing,
  incomplete: startupConfig.incomplete,
  warnings: startupConfig.warnings,
}));

const server = http.createServer(handleRequest(false));
startOutboxWorker();
startTelegramWorker();
recoverPendingAgents(config.tenantId);
runAutomationCycle(config.tenantId);
const automationWorker = setInterval(() => { try { runAutomationCycle(config.tenantId); } catch (error) { console.error(JSON.stringify({ event: 'automation_worker_error', message: error.message })); } }, 1000);
automationWorker.unref?.();
server.listen(PORT, '127.0.0.1', () => console.log(`Horizon Fit assistant listening on http://localhost:${PORT} · webhook público aislado en http://localhost:${WEBHOOK_PORT}/webhooks/whatsapp`));
if (WEBHOOK_PORT && WEBHOOK_PORT !== PORT) http.createServer(handleRequest(true)).listen(WEBHOOK_PORT, '127.0.0.1', () => console.log(`WhatsApp webhook-only server listening on http://localhost:${WEBHOOK_PORT}/webhooks/whatsapp`));
