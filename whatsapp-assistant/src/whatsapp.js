import crypto from 'node:crypto';
import { helpers } from './store.js';
import { config } from './config.js';
import { recordMeta, handleMetaStatuses } from './meta.js';
import { ingestInboundMessage, scheduleAgent, flushConversation } from './core/conversations.js';
import { resolveWhatsAppIdentifiers } from './channels/whatsapp-identifiers.js';

export { scheduleAgent, flushConversation };

export function verifyMetaSignature(rawBody, signature, appSecret = process.env.META_APP_SECRET) {
  if (!appSecret) return config.allowUnsignedWebhooks;
  if (!signature?.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const actual = signature.slice(7);
  return actual.length === expected.length && crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

export function verifyMetaChallenge(query) {
  return query['hub.mode'] === 'subscribe' && query['hub.verify_token'] === config.meta.verifyToken ? query['hub.challenge'] : null;
}

export function queueInbound({ tenantId = process.env.TENANT_ID || 'horizon-fit', waId, name, text, messageId = helpers.id('wamid'), channel = 'simulator' }) {
  return ingestInboundMessage({ tenantId, channel, externalUserId: waId, name, text, messageId, type: 'text' });
}

export function processMetaWebhookPayload(payload) {
  let accepted = 0;
  let duplicates = 0;
  let statuses = 0;
  let ignored = 0;
  let phoneIdentifiers = 0;
  let bsuidIdentifiers = 0;
  const ignoredReasons = {};
  const ignore = (reason) => { ignored += 1; ignoredReasons[reason] = (ignoredReasons[reason] || 0) + 1; };
  for (const entry of payload.entry || []) {
    if (entry.id && config.meta.businessAccountId && entry.id !== config.meta.businessAccountId) { ignore('waba_id_mismatch'); continue; }
    for (const change of entry.changes || []) {
    const value = change.value || {};
    if (value.metadata?.phone_number_id && config.meta.phoneNumberId && value.metadata.phone_number_id !== config.meta.phoneNumberId) { ignore('phone_number_id_mismatch'); continue; }
    if (value.statuses?.length) {
      handleMetaStatuses(value.statuses);
      statuses += value.statuses.length;
    }
    for (const message of value.messages || []) {
      if (message.type !== 'text') { ignore(`message_type:${message.type || 'unknown'}`); continue; }
      const contact = value.contacts?.find((item) => item.user_id === message.from_user_id || item.wa_id === message.from) || value.contacts?.[0] || {};
      const identifiers = resolveWhatsAppIdentifiers(message, contact);
      if (message.from === config.meta.phoneNumberId || message.from_user_id === config.meta.phoneNumberId) { ignore('self_echo'); continue; }
      if (identifiers.phoneNumber) phoneIdentifiers += 1;
      if (identifiers.bsuid) bsuidIdentifiers += 1;
      const providerSeconds = Number(message.timestamp);
      try {
        const result = ingestInboundMessage({ tenantId: config.tenantId, channel: 'whatsapp', externalUserId: identifiers.externalUserId, phoneNumber: identifiers.phoneNumber, bsuid: identifiers.bsuid, parentBsuid: identifiers.parentBsuid, name: contact.profile?.name || contact.profile?.username, text: message.text?.body || '', messageId: message.id, type: 'text', metadata: { provider: 'meta', phoneNumberId: value.metadata?.phone_number_id || null, whatsappPhoneNumber: identifiers.phoneNumber, whatsappBsuid: identifiers.bsuid, whatsappParentBsuid: identifiers.parentBsuid }, securityContext: { authenticatedWebhook: true }, providerTimestamp: Number.isFinite(providerSeconds) && providerSeconds > 0 && providerSeconds < 8_640_000_000_000 ? new Date(providerSeconds * 1000).toISOString() : null, replyReference: message.context?.id || null });
        if (result.duplicate) duplicates += 1; else accepted += 1;
      } catch (error) {
        if (['invalid_message_content', 'message_too_large', 'invalid_event_id', 'invalid_channel_identity'].includes(error.message)) ignore(error.message);
        else throw error;
      }
    }
    }
  }
  recordMeta({ lastEventAt: helpers.now() });
  return { accepted, duplicates, statuses, ignored, ignoredReasons, identifierStats: { phone: phoneIdentifiers, bsuid: bsuidIdentifiers } };
}
