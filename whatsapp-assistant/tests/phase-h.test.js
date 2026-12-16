import test from 'node:test';
import assert from 'node:assert/strict';
import { applyConversationAction, normalizeConversationState } from '../src/core/conversation-state.js';
import { enqueueTelegramAlertInState, testing as telegramTesting } from '../src/notifications/telegram.js';
import { pendingInboundBatch } from '../src/core/conversations.js';

test('pausing a channel is separate from receiving inbound messages', () => {
  const state = {
    integrations: { whatsapp: { enabled: true, automationEnabled: false } },
    conversations: [{ id: 'conv-1', agentPending: true, assistantEnabled: true, humanState: 'assistant', channel: 'whatsapp' }],
    messages: [{ id: 'msg-1', conversationId: 'conv-1', direction: 'inbound', createdAt: '2026-12-15T12:00:00.000Z' }],
  };
  assert.equal(state.integrations.whatsapp.automationEnabled, false);
  assert.equal(state.integrations.whatsapp.enabled, true);
  assert.deepEqual(pendingInboundBatch(state, 'conv-1'), []);
});

test('handoff state machine preserves explicit human ownership until reactivation', () => {
  const conversation = { status: 'open', assistantEnabled: true, humanState: 'assistant' };
  normalizeConversationState(conversation);
  applyConversationAction(conversation, 'handoff', '2026-12-15T12:00:00.000Z');
  assert.equal(conversation.handoffState, 'human_requested');
  assert.equal(conversation.assistantEnabled, false);
  applyConversationAction(conversation, 'takeover', '2026-12-15T12:01:00.000Z');
  assert.equal(conversation.handoffState, 'human_assigned');
  assert.equal(conversation.humanState, 'human');
  applyConversationAction(conversation, 'reactivate', '2026-12-15T12:02:00.000Z');
  assert.equal(conversation.handoffState, 'assistant_active');
  assert.equal(conversation.assistantEnabled, true);
});

test('telegram alerts are persistent, idempotent and bounded to three attempts', () => {
  const state = { telegramAlerts: [] };
  const first = enqueueTelegramAlertInState(state, { conversationId: 'conv-1', text: 'Necesita atención', dedupeKey: 'handoff:conv-1' });
  const duplicate = enqueueTelegramAlertInState(state, { conversationId: 'conv-1', text: 'Duplicada', dedupeKey: 'handoff:conv-1' });
  assert.equal(first.created, true);
  assert.equal(duplicate.created, false);
  assert.equal(state.telegramAlerts.length, 1);
  assert.equal(telegramTesting.MAX_ATTEMPTS, 3);
  assert.ok(telegramTesting.retryDelayMs(2) > telegramTesting.retryDelayMs(1));
});
