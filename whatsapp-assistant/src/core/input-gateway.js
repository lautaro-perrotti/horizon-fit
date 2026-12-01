import crypto from 'node:crypto';

const CHANNELS = new Set(['whatsapp', 'instagram', 'messenger', 'webchat', 'simulator']);
const MAX_TEXT_BYTES = 16_384;

export function canonicalInbound(input, trusted) {
  if (!trusted?.tenantId || !CHANNELS.has(trusted.channel)) throw new Error('untrusted_channel_context');
  if (typeof input.text !== 'string' || !input.text.trim()) throw new Error('invalid_message_content');
  if (Buffer.byteLength(input.text, 'utf8') > MAX_TEXT_BYTES) throw new Error('message_too_large');
  if (typeof input.messageId !== 'string' || !input.messageId || input.messageId.length > 256) throw new Error('invalid_event_id');
  const identity = input.externalUserId || input.bsuid || input.phoneNumber || input.waId;
  if (typeof identity !== 'string' || !identity || identity.length > 256) throw new Error('invalid_channel_identity');
  if (input.type !== 'text') throw new Error('unsupported_message_type');
  return {
    schemaVersion: 1,
    eventId: `${trusted.tenantId}:${trusted.channel}:${input.messageId}`,
    tenantId: trusted.tenantId,
    channel: trusted.channel,
    channelAccountId: trusted.channelAccountId || null,
    channelMessageId: input.messageId,
    conversationId: null,
    identity: { externalUserId: identity, phoneNumber: input.phoneNumber || null, bsuid: input.bsuid || null },
    messageType: 'text',
    messageContent: { originalText: input.text, searchText: input.text.normalize('NFC') },
    receivedAt: new Date().toISOString(),
    providerTimestamp: input.providerTimestamp || null,
    replyReference: input.replyReference || null,
    securityContext: { authenticatedWebhook: trusted.authenticatedWebhook === true, source: trusted.channel },
    traceId: crypto.randomUUID(),
  };
}
