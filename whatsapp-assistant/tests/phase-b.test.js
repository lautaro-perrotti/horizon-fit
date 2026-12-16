import test from 'node:test';
import assert from 'node:assert/strict';
import { testing } from '../src/core/conversation-state.js';

test('conversation state keeps AI, human handoff and lifecycle status independent', () => {
  const conversation = { id: 'c1', status: 'open', assistantEnabled: true, humanState: 'assistant' };
  testing.applyConversationAction(conversation, 'handoff', '2026-12-15T12:00:00.000Z');
  assert.deepEqual({ status: conversation.status, assistantEnabled: conversation.assistantEnabled, humanState: conversation.humanState }, { status: 'pending', assistantEnabled: false, humanState: 'pending' });
  testing.applyConversationAction(conversation, 'takeover', '2026-12-15T12:01:00.000Z');
  assert.deepEqual({ status: conversation.status, assistantEnabled: conversation.assistantEnabled, humanState: conversation.humanState }, { status: 'open', assistantEnabled: false, humanState: 'human' });
  testing.applyConversationAction(conversation, 'resolve', '2026-12-15T12:02:00.000Z');
  assert.equal(conversation.status, 'resolved');
  testing.applyConversationAction(conversation, 'reopen', '2026-12-15T12:03:00.000Z');
  assert.deepEqual({ status: conversation.status, assistantEnabled: conversation.assistantEnabled }, { status: 'open', assistantEnabled: false });
  testing.applyConversationAction(conversation, 'reactivate', '2026-12-15T12:04:00.000Z');
  assert.deepEqual({ status: conversation.status, assistantEnabled: conversation.assistantEnabled, humanState: conversation.humanState }, { status: 'open', assistantEnabled: true, humanState: 'assistant' });
});

test('conversation filters cover message content, channel, operator, tags and lifecycle states', () => {
  const item = { status: 'open', humanState: 'human', assignedTo: 'op-1', channel: 'instagram', summary: 'Consulta de calza', contact: { name: 'Sofía', phone: '+54', tags: ['interés alto'] } };
  assert.equal(testing.matchesConversationFilters(item, { q: 'calza', channel: 'instagram', operator: 'op-1', tag: 'interés alto', status: 'human', content: 'Quiero una calza negra' }), true);
  assert.equal(testing.matchesConversationFilters(item, { q: 'remera', content: 'Quiero una calza negra' }), false);
  assert.equal(testing.matchesConversationFilters(item, { status: 'pending' }), false);
  assert.equal(testing.matchesConversationFilters({ ...item, status: 'pending', humanState: 'pending' }, { status: 'pending' }), true);
});

test('simulated conversations expose their origin channel without changing runtime adapter', () => {
  const conversation = { channel: 'simulator' };
  const messages = [{ channel: 'simulator', metadata: { simulatedChannel: 'messenger' }, createdAt: '2026-12-15T12:00:00.000Z' }, { channel: 'simulator', direction: 'outbound', text: 'respuesta', createdAt: '2026-12-15T12:01:00.000Z' }];
  assert.equal(testing.displayChannel(conversation, messages), 'messenger');
  assert.equal(conversation.channel, 'simulator');
});

test('contact profile keeps channel identities and conversation evidence together', () => {
  const profile = testing.conversationProfile({ id: 'c1' }, {
    contact: { identities: [{ channel: 'whatsapp', externalUserId: 'AR.123' }] },
    messages: [{ id: 'm1', productRefs: ['Top Dynamic'] }],
    outbox: [{ id: 'o1', status: 'failed', errorInfo: { kind: 'timeout' } }],
    alerts: [{ conversationId: 'c1', status: 'open' }],
    feedback: [{ messageId: 'm1', note: 'revisar' }],
  });
  assert.deepEqual(profile.identities[0], { channel: 'whatsapp', externalUserId: 'AR.123' });
  assert.deepEqual(profile.productsMentioned, ['Top Dynamic']);
  assert.equal(profile.delivery[0].status, 'failed');
  assert.equal(profile.alerts.length, 1);
  assert.equal(profile.feedback.length, 1);
});
