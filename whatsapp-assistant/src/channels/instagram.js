import { config } from '../config.js';
import { ingestInboundMessage } from '../core/conversations.js';
import { loadState, mutate, helpers } from '../store.js';
import { graphRequest, normalizeMessagingEvents, safeMetaDiagnostics, sendMetaText, verifyChallenge, verifySignature } from './meta-messaging.js';

const configured = () => Boolean(config.instagram.accessToken && config.instagram.accountId);
const host = () => config.instagram.apiMode === 'instagram_login' ? 'graph.instagram.com' : 'graph.facebook.com';

function record(channel, patch) {
  mutate((state) => { state.integrations[channel] = { ...(state.integrations[channel] || {}), ...patch }; return state.integrations[channel]; });
}

async function sendText({ tenantId, conversationId, messageId, to, recipient, text }) {
  const data = await sendMetaText({ host: host(), version: config.instagram.graphApiVersion, token: config.instagram.accessToken, accountId: config.instagram.accountId, recipientId: recipient || to, text });
  const externalId = data.message_id || data.message?.mid || data.id || null;
  mutate((state) => {
    const message = state.messages.find((item) => item.id === messageId);
    const outbox = state.outbox.find((item) => item.messageId === messageId);
    for (const item of [message, outbox].filter(Boolean)) Object.assign(item, { status: 'sent', externalId, sentAt: helpers.now(), error: null });
    state.integrations.instagram = { ...(state.integrations.instagram || {}), connectionStatus: 'connected', lastMessageSentAt: helpers.now(), lastError: null };
    return message;
  });
  return { ...data, externalId };
}

export function createInstagramAdapter() {
  return {
    id: 'instagram',
    label: 'Instagram Direct',
    kind: 'meta_api',
    status: 'available',
    capabilities: ['text', 'attachments_inbound', 'webhooks', 'human_handoff', 'conversation_window'],
    webhookPath: '/webhooks/instagram',
    verifyWebhook: async (url) => verifyChallenge(url, config.instagram.verifyToken),
    receiveWebhook: async ({ raw, payload, signature }) => {
      if (!verifySignature(raw, signature, config.meta.appSecret)) return { ok: false, status: 401, error: 'invalid_signature' };
      const events = normalizeMessagingEvents(payload, { channel: 'instagram', accountId: config.instagram.accountId });
      let accepted = 0;
      let duplicates = 0;
      for (const event of events) {
        const result = ingestInboundMessage({ tenantId: config.tenantId, channel: 'instagram', externalUserId: event.externalUserId, name: event.metadata.username || event.externalUserId, text: event.text, messageId: event.externalMessageId, type: event.type, metadata: event.metadata });
        if (result.disabled) return { ok: false, status: 503, error: 'channel_disabled' };
        if (result.duplicate) duplicates += 1; else accepted += 1;
      }
      record('instagram', { connectionStatus: 'connected', lastEventAt: helpers.now(), lastReceivedMessageAt: accepted ? helpers.now() : null, lastError: null });
      return { ok: true, accepted, duplicates };
    },
    sendText,
    diagnostics: () => ({ ...safeMetaDiagnostics({ configured: configured(), accountId: config.instagram.accountId, apiMode: config.instagram.apiMode, host: host(), permissions: config.instagram.apiMode === 'instagram_login' ? ['instagram_business_basic', 'instagram_business_manage_messages'] : ['instagram_basic', 'instagram_manage_messages', 'pages_manage_metadata'], webhookConfigured: Boolean(config.instagram.verifyToken && config.meta.appSecret) }), ...(loadState().integrations?.instagram || {}) }),
    testConnection: async () => {
      if (!configured()) return { ok: false, status: 'not_configured', error: 'Faltan INSTAGRAM_ACCESS_TOKEN e INSTAGRAM_ACCOUNT_ID' };
      try {
        const account = await graphRequest({ host: host(), version: config.instagram.graphApiVersion, token: config.instagram.accessToken, pathname: `/${config.instagram.accountId}?fields=id,username,name` });
        record('instagram', { connectionStatus: 'connected', authenticated: true, credentialsConfigured: true, account: { id: account.id, username: account.username || null, name: account.name || null }, lastConnectionCheckAt: helpers.now(), lastError: null });
        return { ok: true, status: 'connected', account: { id: account.id, username: account.username || null, name: account.name || null }, apiMode: config.instagram.apiMode };
      } catch (error) { record('instagram', { connectionStatus: 'auth_error', lastConnectionCheckAt: helpers.now(), lastError: error.message }); return { ok: false, status: 'auth_error', error: error.message }; }
    },
    config: { accountId: config.instagram.accountId, apiMode: config.instagram.apiMode, graphApiVersion: config.instagram.graphApiVersion },
  };
}
