import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyConversationAction, hasExplicitHumanRequest, normalizeConversationState } from '../src/core/conversation-state.js';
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

test('complaints do not create a handoff, while an explicit human request does', () => {
  assert.equal(hasExplicitHumanRequest('Tengo una queja'), false);
  assert.equal(hasExplicitHumanRequest('Sos un bot, no entendés nada'), false);
  assert.equal(hasExplicitHumanRequest('Quiero hablar con una persona'), true);
  assert.equal(hasExplicitHumanRequest('Pasame con alguien del equipo'), true);
  assert.equal(hasExplicitHumanRequest('Atendeme vos'), false);
});

test('a normal message resumes a pending handoff without overriding an operator', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-handoff-recovery-'));
  const conversationsUrl = new URL('../src/core/conversations.js', import.meta.url).href;
  const storeUrl = new URL('../src/store.js', import.meta.url).href;
  const script = `
    import { ingestInboundMessage, flushConversation } from ${JSON.stringify(conversationsUrl)};
    import { loadState } from ${JSON.stringify(storeUrl)};
    const first = ingestInboundMessage({ tenantId: 'horizon-fit', channel: 'simulator', externalUserId: 'handoff-customer', text: 'Quiero hablar con una persona', messageId: 'handoff-1' });
    await flushConversation(first.conversationId);
    let state = loadState();
    let conversation = state.conversations.find((item) => item.id === first.conversationId);
    if (conversation.humanState !== 'pending' || conversation.assistantEnabled !== false) throw new Error('handoff_not_pending');
    const second = ingestInboundMessage({ tenantId: 'horizon-fit', channel: 'simulator', externalUserId: 'handoff-customer', text: 'Hola, atendeme vos', messageId: 'handoff-2' });
    state = loadState();
    conversation = state.conversations.find((item) => item.id === second.conversationId);
    if (conversation.humanState !== 'assistant' || conversation.assistantEnabled !== true) throw new Error('assistant_not_resumed');
    await flushConversation(second.conversationId);
    state = loadState();
    const outbound = state.messages.filter((item) => item.conversationId === second.conversationId && item.direction === 'outbound');
    if (outbound.length !== 2) throw new Error('expected_two_replies');
    console.log(JSON.stringify({ replies: outbound.length, assistant: state.conversations.find((item) => item.id === second.conversationId).assistantEnabled }));
  `;
  try {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd, env: { ...process.env, AI_PROVIDER: 'mock', OPENAI_API_KEY: '', WHATSAPP_ACCESS_TOKEN: '', META_APP_SECRET: '' }, encoding: 'utf8', timeout: 15_000 });
    assert.equal(result.status, 0, result.stderr + '\n' + result.stdout);
    assert.deepEqual(JSON.parse(result.stdout.trim().split('\n').at(-1)), { replies: 2, assistant: true });
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});
