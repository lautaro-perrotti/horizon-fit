import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadState, mutate, helpers } from './store.js';
import { config, getStartupConfigReport } from './config.js';
import { flushConversation, recoverPendingAgents } from './core/conversations.js';
import { searchProductsLive, searchKnowledgeLive } from './agent.js';
import { getWooCommerceDiagnostics, searchStorefrontProducts, testWooCommerceConnection } from './integrations/woocommerce.js';
import { getMetaStatus, testMetaConnection } from './meta.js';
import { getChannelAdapter, getChannelCatalog } from './channels/index.js';
import { resolveWhatsAppSendIdentifiers } from './channels/whatsapp-identifiers.js';
import { closeRealtimeClient, subscribeRealtime } from './realtime.js';
import { enqueueOutbound, retryOutbound, startOutboxWorker } from './outbox.js';
import { supersedePendingAssistantReplies } from './core/reply-queue.js';
import { validateEditableSettings } from './core/settings-policy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const PORT = config.port;
const WEBHOOK_PORT = config.webhookPort;
const ADMIN_TOKEN = config.adminToken;
if (!ADMIN_TOKEN) throw new Error('ADMIN_TOKEN_required');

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
const requireAuth = (req, res) => { if (req.headers.authorization !== `Bearer ${ADMIN_TOKEN}` && req.headers['x-admin-token'] !== ADMIN_TOKEN) { send(res, 401, { error: 'unauthorized' }); return false; } return true; };
const findConversation = (state, id) => state.conversations.find((conversation) => conversation.id === id && conversation.tenantId === config.tenantId);
const logWebhook = (payload) => console.log(JSON.stringify({ event: 'webhook', at: new Date().toISOString(), ...payload }));

function overview() {
  const state = loadState();
  const tenantId = config.tenantId;
  const conversations = state.conversations.filter((item) => item.tenantId === tenantId);
  const messages = state.messages.filter((item) => item.tenantId === tenantId);
  const processingTimes = messages.filter((item) => item.source === 'assistant' && Number.isFinite(item.latencyMs)).map((item) => item.latencyMs).sort((a, b) => a - b);
  const responseTime = processingTimes.length ? `${(processingTimes[Math.ceil(processingTimes.length / 2) - 1] / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} s` : 'Sin datos';
  return { activeConversations: conversations.filter((item) => item.status !== 'closed').length, received: messages.filter((item) => item.direction === 'inbound').length, newContacts: state.contacts.filter((item) => item.tenantId === tenantId && item.tags?.includes('nuevo')).length, leads: state.leads.filter((item) => item.tenantId === tenantId).length, pendingHuman: conversations.filter((item) => item.humanState === 'pending' || item.humanState === 'human').length, technicalErrors: conversations.filter((item) => item.technicalError).length, pendingDelivery: state.outbox.filter((item) => item.tenantId === tenantId && ['pending_send', 'sending', 'retry_pending', 'failed'].includes(item.status)).length, aiSpend: null, responseTime, toolCalls: messages.reduce((total, item) => total + (item.toolCalls?.length || 0), 0) };
}

async function api(req, res, url) {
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
    if (data.action === 'enable' || data.action === 'disable') return send(res, 200, mutate((current) => { current.integrations[channelMatch[1]] = { ...(current.integrations[channelMatch[1]] || {}), enabled: data.action === 'enable', updatedAt: helpers.now() }; return { id: adapter.id, enabled: data.action === 'enable' }; }));
  }
  if (req.method === 'GET' && url.pathname === '/api/whatsapp/status') return send(res, 200, getMetaStatus());
  if (req.method === 'POST' && url.pathname === '/api/whatsapp/test') return send(res, 200, await testMetaConnection());
  if (req.method === 'GET' && url.pathname === '/api/conversations') {
    const q = (url.searchParams.get('q') || '').toLowerCase();
    const channel = (url.searchParams.get('channel') || '').toLowerCase();
    const status = (url.searchParams.get('status') || '').toLowerCase();
    const conversations = state.conversations.filter((item) => item.tenantId === tenantId).map((item) => ({ ...item, contact: state.contacts.find((contact) => contact.id === item.contactId && contact.tenantId === tenantId), lastMessage: state.messages.filter((message) => message.conversationId === item.id && message.tenantId === tenantId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0], deliveryErrors: state.outbox.filter((outbox) => outbox.conversationId === item.id && outbox.tenantId === tenantId && ['failed', 'retry_pending'].includes(outbox.status)).length })).map((item) => ({ ...item, channel: item.channel || item.lastMessage?.channel || 'simulator' })).filter((item) => { const c = item.contact; const statusMatch = !status || (status === 'pending' ? item.humanState === 'pending' || item.status === 'pending' : status === 'human' ? item.humanState === 'human' : item.status === status); return statusMatch && (!channel || item.channel === channel) && (!q || `${c?.name} ${c?.phone} ${item.summary}`.toLowerCase().includes(q)); }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return send(res, 200, conversations);
  }
  const conversationNotesMatch = url.pathname.match(/^\/api\/conversations\/([^/]+)\/notes$/);
  if (req.method === 'GET' && conversationNotesMatch) { if (!findConversation(state, conversationNotesMatch[1])) return send(res, 404, { error: 'not_found' }); return send(res, 200, state.notes.filter((note) => note.tenantId === tenantId && note.conversationId === conversationNotesMatch[1]).sort((a, b) => a.createdAt.localeCompare(b.createdAt))); }
  const conversationMatch = url.pathname.match(/^\/api\/conversations\/([^/]+)$/);
  if (req.method === 'GET' && conversationMatch) { const conversation = findConversation(state, conversationMatch[1]); if (!conversation) return send(res, 404, { error: 'not_found' }); const messages = state.messages.filter((item) => item.conversationId === conversation.id && item.tenantId === tenantId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); return send(res, 200, { ...conversation, channel: conversation.channel || messages.find((item) => item.channel)?.channel || 'simulator', contact: state.contacts.find((item) => item.id === conversation.contactId && item.tenantId === tenantId), messages, outbox: state.outbox.filter((item) => item.conversationId === conversation.id && item.tenantId === tenantId), lead: state.leads.find((item) => item.conversationId === conversation.id && item.tenantId === tenantId) || null }); }
  if (req.method === 'POST' && conversationMatch) {
    const { data } = await parseBody(req); const conversation = findConversation(state, conversationMatch[1]); if (!conversation) return send(res, 404, { error: 'not_found' });
    if (data.action === 'toggle-assistant') return send(res, 200, mutate((current) => { const item = findConversation(current, conversation.id); item.assistantEnabled = Boolean(data.enabled); item.humanState = item.assistantEnabled ? 'assistant' : 'human'; item.status = item.assistantEnabled ? 'open' : 'pending'; item.updatedAt = helpers.now(); if (!item.assistantEnabled) supersedePendingAssistantReplies(current, item.id); return item; }));
    if (data.action === 'handoff') return send(res, 200, mutate((current) => { const item = findConversation(current, conversation.id); item.assistantEnabled = false; item.humanState = 'pending'; item.status = 'pending'; item.updatedAt = helpers.now(); supersedePendingAssistantReplies(current, item.id); return item; }));
    if (data.action === 'takeover') return send(res, 200, mutate((current) => { const item = findConversation(current, conversation.id); item.humanState = 'human'; item.assistantEnabled = false; item.updatedAt = helpers.now(); supersedePendingAssistantReplies(current, item.id); return item; }));
    if (data.action === 'reactivate') return send(res, 200, mutate((current) => { const item = findConversation(current, conversation.id); item.humanState = 'assistant'; item.assistantEnabled = true; item.status = 'open'; item.updatedAt = helpers.now(); return item; }));
    if (data.action === 'retry-delivery') { const messageId = String(data.messageId || ''); if (!messageId) return send(res, 400, { error: 'message_id_required' }); const result = await retryOutbound(messageId, { tenantId, conversationId: conversation.id }); return send(res, result.ok === false ? 404 : 200, result); }
    if (data.action === 'assign') return send(res, 200, mutate((current) => { const item = findConversation(current, conversation.id); item.assignedTo = data.operatorId || null; item.updatedAt = helpers.now(); current.audit.push({ id: helpers.id('audit'), tenantId, conversationId: conversation.id, action: 'assign', actor: data.operatorId || 'unassigned', createdAt: helpers.now() }); return item; }));
    if (data.action === 'add-tag' || data.action === 'remove-tag') return send(res, 200, mutate((current) => { const item = findConversation(current, conversation.id); const contact = current.contacts.find((entry) => entry.id === item.contactId); contact.tags ||= []; if (data.action === 'add-tag' && data.tag && !contact.tags.includes(data.tag)) contact.tags.push(String(data.tag).slice(0, 40)); if (data.action === 'remove-tag' && data.tag) contact.tags = contact.tags.filter((tag) => tag !== data.tag); return contact; }));
    if (data.action === 'add-note') return send(res, 201, mutate((current) => { const note = { id: helpers.id('note'), tenantId, conversationId: conversation.id, author: data.author || 'Perkor Studio', text: String(data.text || '').trim().slice(0, 2000), createdAt: helpers.now() }; if (!note.text) return null; current.notes.push(note); return note; }));
    if (data.action === 'send') {
      const text = String(data.text || '').trim(); if (!text) return send(res, 400, { error: 'text_required' });
      const channel = conversation.channel || state.messages.find((message) => message.conversationId === conversation.id && message.channel)?.channel || 'simulator';
      const contact = state.contacts.find((item) => item.id === conversation.contactId && item.tenantId === tenantId);
      const whatsappRecipient = channel === 'whatsapp' ? resolveWhatsAppSendIdentifiers({ conversation, contact }) : {};
      const outboundTo = channel === 'whatsapp' ? whatsappRecipient.phoneNumber || contact?.waId || null : conversation.externalUserId || contact?.waId;
      const outboundRecipient = channel === 'whatsapp' ? whatsappRecipient.bsuid || contact?.whatsappUserId || null : null;
      const message = mutate((current) => { const item = findConversation(current, conversation.id); item.channel = channel; const createdAt = helpers.now(); const created = { id: helpers.id('msg'), tenantId, conversationId: conversation.id, direction: 'outbound', channel, type: 'text', text, status: channel === 'simulator' ? 'simulated' : 'queued', createdAt }; current.messages.push(created); current.outbox.push({ id: helpers.id('out'), messageId: created.id, tenantId, conversationId: conversation.id, to: outboundTo, recipient: outboundRecipient, text, status: channel === 'simulator' ? 'simulated' : 'pending_send', createdAt }); item.updatedAt = createdAt; item.unread = 0; return created; });
      await enqueueOutbound({ tenantId, conversationId: conversation.id, messageId: message.id, channel, to: outboundTo, recipient: outboundRecipient, text });
      const latest = loadState().messages.find((item) => item.id === message.id) || message;
      return send(res, 201, latest);
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/products') return send(res, 200, [...await searchStorefrontProducts('', { limit: 40, includeVariants: false }), ...state.products.filter((item) => item.tenantId === tenantId && item.source === 'dashboard')]);
  if (req.method === 'GET' && url.pathname === '/api/operators') return send(res, 200, [{ id: 'perkor-admin', name: 'Perkor Studio', role: 'admin' }]);
  if (req.method === 'POST' && url.pathname === '/api/products') { const { data } = await parseBody(req); return send(res, 201, mutate((current) => { const product = { id: helpers.id('prod'), tenantId, name: data.name, slug: data.slug || String(data.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-'), category: data.category || 'General', price: Number(data.price || 0), currency: 'ARS', stockStatus: data.stockStatus || 'consultar', sizes: data.sizes || [], description: data.description || '', source: 'dashboard', url: data.url || '' }; current.products.push(product); return product; })); }
  if (req.method === 'GET' && url.pathname === '/api/knowledge') return send(res, 200, state.knowledge.filter((item) => item.tenantId === tenantId));
  if (req.method === 'POST' && url.pathname === '/api/knowledge') { const { data } = await parseBody(req); return send(res, 201, mutate((current) => { const item = { id: helpers.id('kb'), tenantId, title: data.title, type: data.type || 'faq', status: 'published', content: data.content || '', updatedAt: helpers.now() }; current.knowledge.push(item); return item; })); }
  if (req.method === 'GET' && url.pathname === '/api/leads') return send(res, 200, state.leads.filter((item) => item.tenantId === tenantId).map((lead) => ({ ...lead, contact: state.contacts.find((item) => item.id === lead.contactId && item.tenantId === tenantId) })));
  if (req.method === 'GET' && url.pathname === '/api/settings') return send(res, 200, state.settings[tenantId]);
  if (req.method === 'PUT' && url.pathname === '/api/settings') { const { data } = await parseBody(req); let updates; try { updates = validateEditableSettings(data); } catch { return send(res, 400, { error: 'invalid_settings' }); } return send(res, 200, mutate((current) => { current.settings[tenantId] = { ...current.settings[tenantId], ...updates, updatedAt: helpers.now() }; return current.settings[tenantId]; })); }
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
  missing: startupConfig.missing,
  incomplete: startupConfig.incomplete,
  warnings: startupConfig.warnings,
}));

const server = http.createServer(handleRequest(false));
startOutboxWorker();
recoverPendingAgents(config.tenantId);
server.listen(PORT, '127.0.0.1', () => console.log(`Horizon Fit assistant listening on http://localhost:${PORT} · webhook público aislado en http://localhost:${WEBHOOK_PORT}/webhooks/whatsapp`));
if (WEBHOOK_PORT && WEBHOOK_PORT !== PORT) http.createServer(handleRequest(true)).listen(WEBHOOK_PORT, () => console.log(`WhatsApp webhook-only server listening on http://localhost:${WEBHOOK_PORT}/webhooks/whatsapp`));
