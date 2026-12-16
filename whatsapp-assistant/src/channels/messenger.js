import { config } from '../config.js';
import { ingestInboundMessage } from '../core/conversations.js';
import { loadState, mutate, helpers } from '../store.js';
import { graphRequest, normalizeMessagingEvents, safeMetaDiagnostics, sendMetaText, verifyChallenge, verifySignature } from './meta-messaging.js';

const configured = () => Boolean(config.messenger.pageAccessToken && config.messenger.pageId);

function record(channel, patch) {
  mutate((state) => { state.integrations[channel] = { ...(state.integrations[channel] || {}), ...patch }; return state.integrations[channel]; });
}

async function sendText({ messageId, to, recipient, text }) {
  const data = await sendMetaText({ host: 'graph.facebook.com', version: config.messenger.graphApiVersion, token: config.messenger.pageAccessToken, accountId: config.messenger.pageId, recipientId: recipient || to, messagingType: 'RESPONSE', text });
  const externalId = data.message_id || data.message?.mid || data.id || null;
  mutate((state) => {
    const message = state.messages.find((item) => item.id === messageId);
    const outbox = state.outbox.find((item) => item.messageId === messageId);
    for (const item of [message, outbox].filter(Boolean)) Object.assign(item, { status: 'sent', externalId, sentAt: helpers.now(), error: null });
    state.integrations.messenger = { ...(state.integrations.messenger || {}), connectionStatus: 'connected', lastMessageSentAt: helpers.now(), lastError: null };
    return message;
  });
  return { ...data, externalId };
}

export function createMessengerAdapter() {
  return {
    id: 'messenger',
    label: 'Facebook Messenger',
    kind: 'meta_api',
    status: 'available',
    capabilities: ['text', 'attachments_inbound', 'webhooks', 'human_handoff', 'conversation_window'],
    webhookPath: '/webhooks/messenger',
    verifyWebhook: async (url) => verifyChallenge(url, config.messenger.verifyToken),
    receiveWebhook: async ({ raw, payload, signature }) => {
      if (!verifySignature(raw, signature, config.meta.appSecret)) return { ok: false, status: 401, error: 'invalid_signature' };
      const events = normalizeMessagingEvents(payload, { channel: 'messenger', accountId: config.messenger.pageId });
      let accepted = 0;
      let duplicates = 0;
      for (const event of events) {
        const result = ingestInboundMessage({ tenantId: config.tenantId, channel: 'messenger', externalUserId: event.externalUserId, name: event.externalUserId, text: event.text, messageId: event.externalMessageId, type: event.type, metadata: event.metadata });
        if (result.disabled) return { ok: false, status: 503, error: 'channel_disabled' };
        if (result.duplicate) duplicates += 1; else accepted += 1;
      }
      record('messenger', { connectionStatus: 'connected', lastEventAt: helpers.now(), lastReceivedMessageAt: accepted ? helpers.now() : null, lastError: null });
      return { ok: true, accepted, duplicates };
    },
    sendText,
    diagnostics: () => ({ ...safeMetaDiagnostics({ configured: configured(), accountId: config.messenger.pageId, apiMode: 'facebook_login', host: 'graph.facebook.com', permissions: ['pages_messaging', 'pages_manage_metadata'], webhookConfigured: Boolean(config.messenger.verifyToken && config.meta.appSecret) }), ...(loadState().integrations?.messenger || {}) }),
    testConnection: async () => {
      if (!configured()) return { ok: false, status: 'not_configured', error: 'Faltan MESSENGER_PAGE_ACCESS_TOKEN y MESSENGER_PAGE_ID' };
      try {
        const page = await graphRequest({ host: 'graph.facebook.com', version: config.messenger.graphApiVersion, token: config.messenger.pageAccessToken, pathname: `/${config.messenger.pageId}?fields=id,name` });
        record('messenger', { connectionStatus: 'connected', authenticated: true, credentialsConfigured: true, account: { id: page.id, name: page.name || null }, lastConnectionCheckAt: helpers.now(), lastError: null });
        return { ok: true, status: 'connected', account: { id: page.id, name: page.name || null } };
      } catch (error) { record('messenger', { connectionStatus: 'auth_error', lastConnectionCheckAt: helpers.now(), lastError: error.message }); return { ok: false, status: 'auth_error', error: error.message }; }
    },
    config: { pageId: config.messenger.pageId, graphApiVersion: config.messenger.graphApiVersion },
  };
}
