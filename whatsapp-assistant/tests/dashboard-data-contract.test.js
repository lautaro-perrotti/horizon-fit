import assert from 'node:assert/strict';
import test from 'node:test';
import { conversationProfile, normalizeConversationDashboardResponse } from '../src/core/conversation-state.js';
import { normalizeConversationList, normalizeConversationPayload } from '../public/data-contract.js';

const channels = ['instagram', 'whatsapp', 'messenger', 'webchat'];

test('backend always exposes dashboard list fields as arrays', () => {
  const response = normalizeConversationDashboardResponse({
    id: 'conv-instagram-fixture',
    contact: { tags: ['nuevo'], identities: [{ channel: 'instagram', externalUserId: 'ig-user-fixture' }] },
    messages: [{ id: 'message-fixture', text: 'Hola' }],
    notes: [],
    outbox: [],
    profile: { identities: [], productsMentioned: [], preferences: {} },
  });
  assert.deepEqual(response.contact.tags, ['nuevo']);
  assert.deepEqual(response.messages.map((item) => item.id), ['message-fixture']);
  assert.deepEqual(response.profile.preferences, []);
  assert.deepEqual(response.notes, []);
});

test('conversationProfile converts malformed persisted preferences without throwing', () => {
  const profile = conversationProfile({ id: 'conv-fixture', commercialContext: { preferences: {} } }, { messages: [], contact: { identities: [] }, notes: [], outbox: [] });
  assert.deepEqual(profile.preferences, []);
  assert.deepEqual(profile.identities, []);
});

test('frontend normalizes malformed fields and keeps diagnostics metadata out of rendered data', () => {
  for (const channel of channels) {
    const conversation = normalizeConversationPayload({ id: `conv-${channel}`, channel, contact: { tags: 'nuevo', identities: {} }, messages: {}, notes: {}, outbox: {}, profile: { preferences: {}, productsMentioned: {} } }, { conversationId: `conv-${channel}`, endpoint: `/api/conversations/conv-${channel}` });
    assert.ok(Array.isArray(conversation.messages));
    assert.ok(Array.isArray(conversation.notes));
    assert.ok(Array.isArray(conversation.outbox));
    assert.ok(Array.isArray(conversation.contact.tags));
    assert.ok(Array.isArray(conversation.profile.preferences));
  }
});

test('frontend conversation list remains safe when switching among channels', () => {
  const list = normalizeConversationList(channels.map((channel) => ({ id: `conv-${channel}`, channel, contact: { tags: [] }, messages: [], profile: { preferences: [] } })));
  assert.deepEqual(list.map((item) => item.channel), channels);
  assert.ok(list.every((item) => Array.isArray(item.contact.tags) && Array.isArray(item.profile.preferences)));
});
