import { config, isMetaConfigured, maskSecret } from './config.js';
import { loadState, mutate, helpers } from './store.js';
import { buildWhatsAppSendTarget } from './channels/whatsapp-identifiers.js';
import { classifyExternalError, withRetry } from './reliability.js';
import { acceptsDeliveryStatus } from './core/delivery-state.js';
import { syncCommercialContextDelivery } from './core/context-builder.js';

const graphUrl = (path) => `https://graph.facebook.com/${config.meta.graphApiVersion}${path}`;

function recordMeta(patch) {
  mutate((state) => { state.meta = { ...(state.meta || {}), ...patch }; state.integrations.whatsapp = { ...(state.integrations?.whatsapp || {}), ...patch }; return state.meta; });
}

async function graphRequest(path, options = {}, { operationName = 'graph_request', safeToRetry = true } = {}) {
  return withRetry(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch(graphUrl(path), { ...options, signal: controller.signal, headers: { Authorization: `Bearer ${config.meta.accessToken}`, 'Content-Type': 'application/json', ...(options.headers || {}) } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(data.error?.message || `Meta Graph API ${response.status}`);
        error.status = response.status;
        error.meta = data.error || data;
        throw error;
      }
      return data;
    } finally { clearTimeout(timer); }
  }, { service: 'graph', operationName, safeToRetry, logger: console });
}

function updateOutbound(messageId, patch) {
  return mutate((state) => {
    const message = state.messages.find((item) => item.id === messageId);
    if (message && acceptsDeliveryStatus(message.status, patch.status)) { Object.assign(message, patch); syncCommercialContextDelivery(state, messageId, patch.status); }
    const outbox = state.outbox.find((item) => item.messageId === messageId);
    if (outbox && acceptsDeliveryStatus(outbox.status, patch.status)) Object.assign(outbox, patch);
    return message;
  });
}

export async function sendWhatsAppText({ tenantId = config.tenantId, conversationId, messageId, to, recipient, text }) {
  if (!isMetaConfigured()) throw new Error('WhatsApp Cloud API no está configurada: faltan WHATSAPP_ACCESS_TOKEN o WHATSAPP_PHONE_NUMBER_ID');
  try {
    const target = buildWhatsAppSendTarget({ phoneNumber: to, bsuid: recipient });
    if (!target.to && !target.recipient) throw new Error('WhatsApp recipient is missing');
    console.log(JSON.stringify({ event: 'whatsapp_send', apiVersion: config.meta.graphApiVersion, target: { hasPhone: Boolean(target.to), hasBsuid: Boolean(target.recipient), field: target.to ? 'to' : 'recipient' } }));
    const data = await graphRequest(`/${config.meta.phoneNumberId}/messages`, { method: 'POST', body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...target, type: 'text', text: { preview_url: false, body: text } }) }, { operationName: 'whatsapp_send_text', safeToRetry: true });
    const externalId = data.messages?.[0]?.id;
    updateOutbound(messageId, { status: 'sent', externalId, sentAt: helpers.now(), error: null });
    recordMeta({ connectionStatus: 'connected', lastMessageSentAt: helpers.now(), lastError: null });
    console.log(JSON.stringify({ event: 'whatsapp_send_result', status: 'accepted', hasExternalId: Boolean(externalId) }));
    return { ...data, externalId };
  } catch (error) {
    const diagnostics = error.diagnostics || classifyExternalError(error, { service: 'graph' });
    updateOutbound(messageId, { status: 'failed', failedAt: helpers.now(), error: diagnostics.message, errorInfo: diagnostics, attempts: error.attempts || 1 });
    recordMeta({ connectionStatus: diagnostics.kind === 'authentication' || diagnostics.kind === 'permission' ? 'auth_error' : 'error', lastError: diagnostics });
    console.error(JSON.stringify({ event: 'whatsapp_send_error', ...diagnostics, attempts: error.attempts || 1 }));
    throw error;
  }
}

export async function sendWhatsAppTypingIndicator({ messageId, enabled = true } = {}) {
  const startedAt = Date.now();
  const metric = (outcome) => mutate((state) => {
    const previous = state.meta?.typingIndicator || {};
    const next = { ...previous, [outcome]: Number(previous[outcome] || 0) + 1, lastOutcome: outcome, lastLatencyMs: Date.now() - startedAt, lastAt: helpers.now() };
    state.meta = { ...(state.meta || {}), typingIndicator: next };
    state.integrations.whatsapp = { ...(state.integrations?.whatsapp || {}), typingIndicator: next };
    return next;
  });
  const skip = (reason) => { metric('skipped'); console.log(JSON.stringify({ event: 'whatsapp_typing', outcome: 'skipped', reason, latencyMs: Date.now() - startedAt })); return { ok: false, skipped: true, reason }; };
  if (!enabled) return skip('disabled');
  if (!isMetaConfigured()) return skip('not_configured');
  if (typeof messageId !== 'string' || !messageId.trim()) return skip('missing_inbound_wamid');
  metric('requested');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3_000);
  try {
    const response = await fetch(graphUrl(`/${config.meta.phoneNumberId}/messages`), {
      method: 'POST',
      signal: controller.signal,
      headers: { Authorization: `Bearer ${config.meta.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildWhatsAppTypingPayload(messageId)),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error?.message || `Meta Graph API ${response.status}`);
      error.status = response.status;
      throw error;
    }
    metric('accepted');
    console.log(JSON.stringify({ event: 'whatsapp_typing', outcome: 'accepted', latencyMs: Date.now() - startedAt, hasInboundWamid: true }));
    return { ok: true, data };
  } catch (error) {
    const diagnostics = classifyExternalError(error, { service: 'graph' });
    metric('failed');
    console.warn(JSON.stringify({ event: 'whatsapp_typing', outcome: 'failed', kind: diagnostics.kind, status: error.status || null, latencyMs: Date.now() - startedAt }));
    return { ok: false, error: diagnostics };
  } finally {
    clearTimeout(timer);
  }
}

export function buildWhatsAppTypingPayload(messageId) {
  return { messaging_product: 'whatsapp', status: 'read', message_id: messageId, typing_indicator: { type: 'text' } };
}

export async function sendWhatsAppTemplate({ to, recipient, name = 'hello_world', languageCode = 'en_US', components = [] }) {
  if (!isMetaConfigured()) throw new Error('WhatsApp Cloud API no está configurada');
  const target = buildWhatsAppSendTarget({ phoneNumber: to, bsuid: recipient });
  if (!target.to && !target.recipient) throw new Error('WhatsApp recipient is missing');
  return graphRequest(`/${config.meta.phoneNumberId}/messages`, { method: 'POST', body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...target, type: 'template', template: { name, language: { code: languageCode }, ...(components.length ? { components } : {}) } }) });
}

export function handleMetaStatuses(statuses = []) {
  if (!statuses.length) return 0;
  let updated = 0;
  mutate((state) => {
    for (const status of statuses) {
      const message = state.messages.find((item) => item.externalId === status.id);
      const outbox = state.outbox.find((item) => item.externalId === status.id);
      if (message && acceptsDeliveryStatus(message.status, status.status)) { message.status = status.status; message.statusAt = new Date(Number(status.timestamp || Date.now() / 1000) * 1000).toISOString(); if (status.errors) message.error = status.errors[0]?.title || 'Meta delivery error'; syncCommercialContextDelivery(state, message.id, status.status); updated += 1; }
      if (outbox && acceptsDeliveryStatus(outbox.status, status.status)) { outbox.status = status.status; outbox.statusAt = new Date(Number(status.timestamp || Date.now() / 1000) * 1000).toISOString(); if (status.errors) outbox.error = status.errors[0]?.title || 'Meta delivery error'; }
    }
    state.meta = { ...(state.meta || {}), lastStatusAt: helpers.now() };
    state.integrations.whatsapp = { ...(state.integrations?.whatsapp || {}), lastStatusAt: state.meta.lastStatusAt };
    return state;
  });
  return updated;
}

export async function testMetaConnection() {
  if (!isMetaConfigured()) return { ok: false, status: 'not_configured', error: 'Faltan WHATSAPP_ACCESS_TOKEN o WHATSAPP_PHONE_NUMBER_ID' };
  try {
    const fields = 'display_phone_number,verified_name,quality_rating,code_verification_status,is_on_biz_app,platform_type';
    const phone = await graphRequest(`/${config.meta.phoneNumberId}?fields=${fields}`);
    let waba = null;
    let subscribedApps = null;
    let phoneNumbers = null;
    if (config.meta.businessAccountId) {
      waba = await graphRequest(`/${config.meta.businessAccountId}?fields=id,name,status,ownership_type,business_verification_status`);
      subscribedApps = await graphRequest(`/${config.meta.businessAccountId}/subscribed_apps`);
      phoneNumbers = await graphRequest(`/${config.meta.businessAccountId}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating`);
    }
    let token = null;
    if (config.meta.appId && config.meta.appSecret) {
      const appToken = `${config.meta.appId}|${config.meta.appSecret}`;
      const response = await fetch(graphUrl(`/debug_token?input_token=${encodeURIComponent(config.meta.accessToken)}&access_token=${encodeURIComponent(appToken)}`));
      token = await response.json().catch(() => null);
    }
    recordMeta({ connectionStatus: 'connected', lastConnectionCheckAt: helpers.now(), lastError: null, phone });
    return { ok: true, phone, waba, subscribedApps, phoneNumbers, token: token?.data ? { isValid: token.data.is_valid, expiresAt: token.data.expires_at || null, scopes: token.data.scopes || [] } : null };
  } catch (error) {
    recordMeta({ connectionStatus: 'error', lastConnectionCheckAt: helpers.now(), lastError: { message: error.message, status: error.status || null, at: helpers.now() } });
    return { ok: false, status: error.status || 'error', error: error.message };
  }
}

export function getMetaStatus() {
  const state = loadState();
  const meta = state.meta || {};
  const whatsapp = state.integrations?.whatsapp || {};
  return {
    mode: isMetaConfigured() ? 'whatsapp_real' : 'simulator',
    connectionStatus: meta.connectionStatus || (isMetaConfigured() ? 'configured_not_checked' : 'not_configured'),
    credentialsConfigured: isMetaConfigured(),
    webhookConfigured: Boolean(config.meta.verifyToken && config.meta.appSecret),
    authenticated: meta.connectionStatus === 'connected',
    accessToken: config.meta.accessToken ? maskSecret(config.meta.accessToken) : null,
    phoneNumberId: config.meta.phoneNumberId || null,
    businessAccountId: config.meta.businessAccountId || null,
    graphApiVersion: config.meta.graphApiVersion,
    autoReplyEnabled: config.meta.autoReplyEnabled,
    controlledMode: config.meta.controlledMode,
    allowedRecipientCount: config.meta.allowedRecipients.length,
    webhookUrl: `/webhooks/whatsapp`,
    lastEventAt: whatsapp.lastEventAt || null,
    lastReceivedMessageAt: whatsapp.lastReceivedMessageAt || null,
    lastMessageSentAt: whatsapp.lastMessageSentAt || null,
    lastStatusAt: whatsapp.lastStatusAt || null,
    lastConnectionCheckAt: whatsapp.lastConnectionCheckAt || meta.lastConnectionCheckAt || null,
    lastError: whatsapp.lastError || null,
    typingIndicator: whatsapp.typingIndicator || meta.typingIndicator || { requested: 0, accepted: 0, failed: 0, skipped: 0 },
    aiProvider: config.aiProvider,
    aiConfigured: config.aiProvider === 'openai' ? Boolean(config.openaiApiKey) : config.aiProvider === 'mock',
    verifyTokenConfigured: Boolean(config.meta.verifyToken),
  };
}

export { graphUrl, recordMeta };
