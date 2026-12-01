import { config } from '../config.js';
import { flushConversation, ingestInboundMessage } from '../core/conversations.js';
import { loadState, mutate, helpers } from '../store.js';

const buckets = new Map();

function allowedOrigin(origin) {
  return Boolean(origin) && (config.webchat.allowedOrigins.includes('*') || config.webchat.allowedOrigins.includes(origin));
}

function rateAllowed(key) {
  const now = Date.now();
  const bucket = buckets.get(key) || { startedAt: now, count: 0 };
  if (now - bucket.startedAt > 60_000) { bucket.startedAt = now; bucket.count = 0; }
  bucket.count += 1;
  buckets.set(key, bucket);
  return bucket.count <= config.webchat.rateLimitPerMinute;
}

async function sendText({ messageId }) {
  mutate((state) => {
    const message = state.messages.find((item) => item.id === messageId);
    const outbox = state.outbox.find((item) => item.messageId === messageId);
    for (const item of [message, outbox].filter(Boolean)) Object.assign(item, { status: 'sent', sentAt: helpers.now(), error: null });
    state.integrations.webchat = { ...(state.integrations.webchat || {}), connectionStatus: 'connected', lastMessageSentAt: helpers.now(), lastError: null };
    return message;
  });
  return { delivered: true, messageId };
}

export function createWebchatAdapter() {
  return {
    id: 'webchat',
    label: 'Widget web',
    kind: 'first_party',
    status: 'available',
    capabilities: ['text', 'attachments_inbound', 'embedded_widget', 'rate_limiting', 'human_handoff'],
    webhookPath: '/webhooks/webchat',
    allowedOrigin,
    receiveWebhook: async ({ payload, origin, clientIp }) => {
      if (loadState().integrations?.webchat?.enabled !== true) return { ok: false, status: 503, error: 'channel_disabled' };
      if (!allowedOrigin(origin)) return { ok: false, status: 403, error: 'origin_not_allowed' };
      const externalUserId = String(payload.sessionId || '').trim();
      const text = String(payload.message || '').trim();
      if (!externalUserId || !text) return { ok: false, status: 400, error: 'sessionId_and_message_required' };
      if (!rateAllowed(`${origin || 'unknown'}:${clientIp || externalUserId}`)) return { ok: false, status: 429, error: 'rate_limit_exceeded' };
      const result = ingestInboundMessage({ tenantId: config.tenantId, channel: 'webchat', externalUserId, name: payload.name || externalUserId, text, messageId: payload.messageId || `webchat:${externalUserId}:${Date.now()}`, type: 'text', metadata: { provider: 'webchat', clientId: payload.clientId || null, leadData: payload.leadData || {}, origin: origin || null } });
      if (result.disabled) return { ok: false, status: 503, error: 'channel_disabled' };
      if (result.duplicate) return { ok: true, duplicate: true, conversationId: result.conversationId };
      const agentResult = await flushConversation(result.conversationId, config.tenantId);
      const latest = loadState().messages.filter((message) => message.conversationId === result.conversationId && message.direction === 'outbound').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      return { ok: true, duplicate: false, conversationId: result.conversationId, messageId: result.messageId, reply: agentResult?.message?.text || latest?.text || '', leadData: loadState().leads.find((lead) => lead.conversationId === result.conversationId) || null };
    },
    sendText,
    diagnostics: () => ({ connectionStatus: 'connected', authenticated: true, allowedOrigins: config.webchat.allowedOrigins, rateLimitPerMinute: config.webchat.rateLimitPerMinute, ...(loadState().integrations?.webchat || {}) }),
    testConnection: async () => ({ ok: true, status: 'connected', allowedOrigins: config.webchat.allowedOrigins, rateLimitPerMinute: config.webchat.rateLimitPerMinute }),
    config: { allowedOrigins: config.webchat.allowedOrigins, rateLimitPerMinute: config.webchat.rateLimitPerMinute },
  };
}
