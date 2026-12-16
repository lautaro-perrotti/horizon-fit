import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyMetaSignature } from '../src/whatsapp.js';
import { testing } from '../src/agent.js';
import { getChannelCatalog } from '../src/channels/index.js';
import { normalizeMessagingEvents } from '../src/channels/meta-messaging.js';
import { getStartupConfigReport } from '../src/config.js';
import { buildWhatsAppSendTarget, isWhatsAppBsuid, isWhatsAppRecipientAllowed, mergeWhatsAppInboundIdentity, normalizeWhatsAppPhone, resolveWhatsAppIdentifiers, resolveWhatsAppSendIdentifiers } from '../src/channels/whatsapp-identifiers.js';
import { classifyExternalError, withRetry } from '../src/reliability.js';
import { testing as outboxTesting } from '../src/outbox.js';
import { testing as storeTesting } from '../src/store.js';

test('verifies Meta HMAC signatures and rejects tampering', () => {
  const body = JSON.stringify({ hello: 'world' });
  const secret = 'test-secret';
  const digest = crypto.createHmac('sha256', secret).update(body).digest('hex');
  assert.equal(verifyMetaSignature(body, `sha256=${digest}`, secret), true);
  assert.equal(verifyMetaSignature(`${body}x`, `sha256=${digest}`, secret), false);
  assert.equal(verifyMetaSignature(body, 'sha256=bad', secret), false);
});

test('normalizes Argentine Spanish accents for retrieval', () => {
  assert.deepEqual(testing.tokens('¿Qué opciones bordó tenés?'), ['que', 'opciones', 'bordo', 'tenes']);
});

test('detects handoff and lead intent without hard menus', () => {
  assert.equal(testing.wantsHuman('Quiero hablar con una persona'), true);
  assert.equal(testing.wantsLead('Pasame el link, lo quiero comprar'), true);
  assert.equal(testing.wantsLead('Solo estoy mirando'), false);
});

test('mock agent uses grounded product context', () => {
  const reply = testing.composeMockReply({ text: 'Busco algo bordó', contact: { name: 'Sofía' }, products: [{ name: 'Top falda Bordó', price: 1500 }], knowledge: [] });
  assert.match(reply, /Top falda Bordó/);
  assert.match(reply, /stock del talle se confirma/);
});

test('channel registry keeps future channels isolated from WhatsApp', () => {
  const catalog = getChannelCatalog();
  assert.equal(catalog.find((channel) => channel.id === 'whatsapp')?.status, 'active');
  assert.equal(catalog.find((channel) => channel.id === 'instagram')?.status, 'available');
  assert.equal(catalog.find((channel) => channel.id === 'messenger')?.status, 'available');
  assert.equal(catalog.find((channel) => channel.id === 'webchat')?.status, 'available');
});

test('normalizes Meta page and Instagram messaging events without echo loops', () => {
  const events = normalizeMessagingEvents({ object: 'page', entry: [{ messaging: [{ sender: { id: 'user-1' }, recipient: { id: 'page-1' }, timestamp: 1, message: { mid: 'mid-1', text: 'Hola' } }, { sender: { id: 'page-1' }, message: { mid: 'echo-1', text: 'Respuesta', is_echo: true } }] }] }, { channel: 'messenger', accountId: 'page-1' });
  assert.deepEqual(events.map((event) => ({ id: event.externalUserId, message: event.externalMessageId, text: event.text })), [{ id: 'user-1', message: 'mid-1', text: 'Hola' }]);
});

test('startup configuration report exposes statuses without secret values', () => {
  const report = getStartupConfigReport();
  assert.equal(report.precedence, 'process.env > .env.local > .env');
  assert.equal(typeof report.ok, 'boolean');
  assert.deepEqual(Object.keys(report.whatsapp), ['ok', 'missing']);
  assert.equal(report.whatsapp.missing.every((name) => /^[A-Z0-9_]+$/.test(name)), true);
  assert.equal(typeof report.whatsapp.ok, 'boolean');
  assert.equal(Array.isArray(report.missing), true);
});

test('keeps WhatsApp phone numbers and BSUIDs in their correct Graph API fields', () => {
  const identifiers = resolveWhatsAppIdentifiers(
    { from: '+54 9 11 0000-0002', from_user_id: 'AR.0000000000000000' },
    { wa_id: '5491100000002', user_id: 'AR.0000000000000000' },
  );
  assert.equal(identifiers.phoneNumber, '5491100000002');
  assert.equal(identifiers.bsuid, 'AR.0000000000000000');
  assert.deepEqual(buildWhatsAppSendTarget(identifiers), { to: '5491100000002', recipient: 'AR.0000000000000000' });
  assert.deepEqual(buildWhatsAppSendTarget({ bsuid: 'AR.0000000000000000' }), { recipient: 'AR.0000000000000000' });
  assert.equal(isWhatsAppBsuid('AR.0000000000000000'), true);
  assert.equal(normalizeWhatsAppPhone('AR.0000000000000000'), null);
});

test('classifies fetch failures with their cause without exposing secrets', () => {
  const error = new Error('fetch failed: Bearer sk-proj-secret');
  error.cause = { code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND api.openai.com' };
  const diagnostics = classifyExternalError(error, { service: 'openai', durationMs: 214 });
  assert.equal(diagnostics.kind, 'dns');
  assert.equal(diagnostics.code, 'ENOTFOUND');
  assert.equal(diagnostics.durationMs, 214);
  assert.doesNotMatch(diagnostics.message, /sk-proj-secret/);
  assert.equal(diagnostics.retryable, true);
});

test('does not retry permanent Meta recipient errors', async () => {
  let attempts = 0;
  await assert.rejects(() => withRetry(async () => { attempts += 1; const error = new Error('Recipient is not valid'); error.status = 400; error.meta = { code: 131030 }; throw error; }, { service: 'graph', baseDelayMs: 0, logger: { error() {} } }));
  assert.equal(attempts, 1);
});

test('retries a transient provider failure up to three total attempts', async () => {
  let attempts = 0;
  const result = await withRetry(async () => { attempts += 1; if (attempts < 3) { const error = new Error('temporary upstream failure'); error.status = 503; throw error; } return 'ok'; }, { service: 'openai', baseDelayMs: 0, logger: { error() {} } });
  assert.equal(result, 'ok');
  assert.equal(attempts, 3);
});

test('technical failures do not become human handoff without explicit intent', () => {
  assert.deepEqual(testing.technicalFailureState({ explicitHumanIntent: false, diagnostics: { kind: 'timeout' } }), { shouldHandoff: false, preserveAssistant: true, technicalError: { kind: 'timeout' } });
  assert.equal(testing.technicalFailureState({ explicitHumanIntent: true }).shouldHandoff, true);
});

test('outbox idempotency skips delivered and in-flight messages', () => {
  assert.equal(outboxTesting.shouldDispatch('read'), false);
  assert.equal(outboxTesting.shouldDispatch('pending_send', true), false);
  assert.equal(outboxTesting.shouldDispatch('retry_pending'), true);
});

test('verified test destination survives consecutive inbound identities and restart normalization', () => {
  const conversation = {
    channel: 'whatsapp',
    externalUserId: 'AR.0000000000000000',
    whatsappRecipient: { phoneNumber: '5491100000001', bsuid: 'AR.0000000000000000' },
    whatsappTestAssociation: { environment: 'test', phoneNumber: '541100000001', bsuid: 'AR.0000000000000000' },
  };
  const contact = { waId: '5491100000001', whatsappUserId: 'AR.0000000000000000' };
  const first = resolveWhatsAppSendIdentifiers({ conversation, contact });
  conversation.whatsappRecipient = { phoneNumber: '5491100000001', bsuid: 'AR.0000000000000000' };
  const second = resolveWhatsAppSendIdentifiers({ conversation, contact });
  assert.equal(first.phoneNumber, '541100000001');
  assert.equal(second.phoneNumber, '541100000001');
  assert.equal(second.source, 'verified_test_association');

  const base = { contacts: [{ id: 'contact', tenantId: 'horizon-fit', ...contact }], conversations: [{ id: 'conversation', tenantId: 'horizon-fit', contactId: 'contact', ...conversation }], messages: [], events: [], outbox: [], notes: [], audit: [], integrations: {}, meta: {} };
  const afterRestart = storeTesting.normalizeState(JSON.parse(JSON.stringify(base)));
  const afterSecondRestart = storeTesting.normalizeState(JSON.parse(JSON.stringify(afterRestart)));
  assert.equal(afterRestart.conversations[0].whatsappSendTarget.phoneNumber, '541100000001');
  assert.equal(afterSecondRestart.conversations[0].whatsappSendTarget.phoneNumber, '541100000001');
});

test('consecutive inbound messages update observed identity but never the verified send target', () => {
  const original = { whatsappTestAssociation: { environment: 'test', phoneNumber: '541100000001', bsuid: 'AR.0000000000000000' }, whatsappSendTarget: { phoneNumber: '541100000001', bsuid: 'AR.0000000000000000' }, whatsappRecipient: { phoneNumber: '5491100000001', bsuid: 'AR.0000000000000000' } };
  const first = mergeWhatsAppInboundIdentity(original, { externalUserId: 'AR.0000000000000000', phoneNumber: '5491100000001', bsuid: 'AR.0000000000000000' });
  const second = mergeWhatsAppInboundIdentity(first, { externalUserId: 'AR.0000000000000000', phoneNumber: '5491100000001', bsuid: 'AR.0000000000000000' });
  assert.equal(first.whatsappRecipient.phoneNumber, '5491100000001');
  assert.equal(second.whatsappSendTarget.phoneNumber, '541100000001');
  assert.equal(second.whatsappSendTarget.source, 'verified_test_association');
});

test('controlled WhatsApp mode matches authorized phones after normalization and BSUIDs exactly', () => {
  const conversation = {
    externalUserId: 'AR.0000000000000000',
    whatsappRecipient: { phoneNumber: '5491131150999', bsuid: 'AR.0000000000000000' },
  };
  assert.equal(isWhatsAppRecipientAllowed(conversation, ['+54 11 3115-0999']), true);
  assert.equal(isWhatsAppRecipientAllowed(conversation, ['AR.0000000000000000']), true);
  assert.equal(isWhatsAppRecipientAllowed(conversation, ['AR.OTHER']), false);
  assert.equal(isWhatsAppRecipientAllowed(conversation, []), false);
});
