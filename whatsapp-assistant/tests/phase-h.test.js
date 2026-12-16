import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyConversationAction, hasExplicitHumanRequest, normalizeConversationState } from '../src/core/conversation-state.js';
import { enqueueTelegramAlertInState, testing as telegramTesting } from '../src/notifications/telegram.js';
import { pendingInboundBatch } from '../src/core/conversations.js';
import { discardPendingAssistantWork } from '../src/core/reply-queue.js';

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
  assert.equal(hasExplicitHumanRequest('¿Vos me estás tomando el pelo?'), false);
  assert.equal(hasExplicitHumanRequest('Sos un bot, no entendés nada'), false);
  assert.equal(hasExplicitHumanRequest('Quiero hablar con una persona'), true);
  assert.equal(hasExplicitHumanRequest('Pasame con alguien del equipo'), true);
  assert.equal(hasExplicitHumanRequest('Atendeme vos'), false);
});

test('manual reactivation discards historical pending work instead of replaying it', () => {
  const state = {
    conversations: [{ id: 'conv_legacy', agentPending: true, agentPendingMessageIds: ['m_old'] }],
    messages: [
      { id: 'm_old', conversationId: 'conv_legacy', direction: 'inbound', text: 'mensaje viejo' },
      { id: 'm_done', conversationId: 'conv_legacy', direction: 'inbound', text: 'ya procesado', agentProcessedAt: '2026-12-16T00:00:00.000Z' },
    ],
  };
  const skipped = discardPendingAssistantWork(state, 'conv_legacy', '2026-12-16T01:00:00.000Z');
  assert.equal(skipped, 1);
  assert.equal(state.messages[0].agentProcessingOutcome, 'skipped');
  assert.equal(state.conversations[0].agentPending, false);
  assert.deepEqual(state.conversations[0].agentPendingMessageIds, []);
});

test('the real handoff regression stays conversational, resumes, and respects an operator takeover', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-handoff-recovery-'));
  const conversationsUrl = new URL('../src/core/conversations.js', import.meta.url).href;
  const storeUrl = new URL('../src/store.js', import.meta.url).href;
  const stateUrl = new URL('../src/core/conversation-state.js', import.meta.url).href;
  const script = `
    import { ingestInboundMessage, flushConversation } from ${JSON.stringify(conversationsUrl)};
    import { loadState, mutate } from ${JSON.stringify(storeUrl)};
    import { applyConversationAction } from ${JSON.stringify(stateUrl)};
    const customer = 'handoff-customer';
    const turns = [
      ['Hola', 'handoff-1'],
      ['¿Vos me estás tomando el pelo?', 'handoff-2'],
      ['Atendeme vos', 'handoff-3'],
      ['Hola', 'handoff-4'],
      ['Hey', 'handoff-5'],
      ['Le estoy hablando al bot no me da bola', 'handoff-6'],
    ];
    let first = null;
    for (const [text, messageId] of turns) {
      const event = ingestInboundMessage({ tenantId: 'horizon-fit', channel: 'simulator', externalUserId: customer, text, messageId });
      first ||= event;
      await flushConversation(event.conversationId);
      const state = loadState();
      const conversation = state.conversations.find((item) => item.id === event.conversationId);
      if (conversation.humanState !== 'assistant' || conversation.assistantEnabled !== true) throw new Error('unexpected_handoff:' + text);
    }
    let state = loadState();
    let outbound = state.messages.filter((item) => item.conversationId === first.conversationId && item.direction === 'outbound');
    if (outbound.length !== turns.length) throw new Error('expected_conversational_replies');
    const humanRequest = ingestInboundMessage({ tenantId: 'horizon-fit', channel: 'simulator', externalUserId: customer, text: 'Quiero hablar con una persona', messageId: 'handoff-7' });
    await flushConversation(humanRequest.conversationId);
    state = loadState();
    let conversation = state.conversations.find((item) => item.id === humanRequest.conversationId);
    if (conversation.humanState !== 'pending' || conversation.assistantEnabled !== false) throw new Error('handoff_not_pending');
    const resumed = ingestInboundMessage({ tenantId: 'horizon-fit', channel: 'simulator', externalUserId: customer, text: 'Atendeme vos', messageId: 'handoff-8' });
    state = loadState();
    conversation = state.conversations.find((item) => item.id === resumed.conversationId);
    if (conversation.humanState !== 'assistant' || conversation.assistantEnabled !== true) throw new Error('assistant_not_resumed');
    await flushConversation(resumed.conversationId);
    state = loadState();
    outbound = state.messages.filter((item) => item.conversationId === resumed.conversationId && item.direction === 'outbound');
    if (outbound.length !== turns.length + 2) throw new Error('expected_resumed_reply');
    mutate((current) => { applyConversationAction(current.conversations.find((item) => item.id === resumed.conversationId), 'takeover', new Date().toISOString()); return current; });
    const operatorOwned = ingestInboundMessage({ tenantId: 'horizon-fit', channel: 'simulator', externalUserId: customer, text: 'Hola', messageId: 'handoff-9' });
    await flushConversation(operatorOwned.conversationId);
    state = loadState();
    conversation = state.conversations.find((item) => item.id === operatorOwned.conversationId);
    outbound = state.messages.filter((item) => item.conversationId === operatorOwned.conversationId && item.direction === 'outbound');
    if (conversation.humanState !== 'human' || conversation.assistantEnabled !== false || outbound.length !== turns.length + 2) throw new Error('operator_takeover_was_overridden');
    console.log(JSON.stringify({ replies: outbound.length, resumed: true, operatorProtected: true }));
  `;
  try {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd, env: { ...process.env, AI_PROVIDER: 'mock', OPENAI_API_KEY: '', WHATSAPP_ACCESS_TOKEN: '', META_APP_SECRET: '' }, encoding: 'utf8', timeout: 15_000 });
    assert.equal(result.status, 0, result.stderr + '\n' + result.stdout);
    assert.deepEqual(JSON.parse(result.stdout.trim().split('\n').at(-1)), { replies: 8, resumed: true, operatorProtected: true });
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test('an authenticated WhatsApp event reaches the agent and outbox without external network calls', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-whatsapp-flow-'));
  const conversationsUrl = new URL('../src/core/conversations.js', import.meta.url).href;
  const storeUrl = new URL('../src/store.js', import.meta.url).href;
  const script = `
    let requests = 0;
    globalThis.fetch = async () => {
      requests += 1;
      return new Response(JSON.stringify({ messages: [{ id: 'wamid.synthetic.' + requests }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const { ingestInboundMessage, flushConversation } = await import(${JSON.stringify(conversationsUrl)});
    const { loadState } = await import(${JSON.stringify(storeUrl)});
    const inbound = ingestInboundMessage({ tenantId: 'horizon-fit', channel: 'whatsapp', externalUserId: 'AR.synthetic', phoneNumber: '5491100000001', bsuid: 'AR.synthetic', text: '¿Vos me estás tomando el pelo?', messageId: 'wamid.synthetic.inbound', securityContext: { authenticatedWebhook: true } });
    await flushConversation(inbound.conversationId);
    await new Promise((resolve) => setTimeout(resolve, 25));
    const state = loadState();
    const outbound = state.messages.filter((item) => item.conversationId === inbound.conversationId && item.direction === 'outbound');
    const outbox = state.outbox.filter((item) => item.conversationId === inbound.conversationId);
    console.log(JSON.stringify({ inbound: true, outbound: outbound.length, outbox: outbox.length, messageStatus: outbound[0]?.status, outboxStatus: outbox[0]?.status, requests, handoff: state.conversations.find((item) => item.id === inbound.conversationId).humanState }));
  `;
  try {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd, env: { ...process.env, AI_PROVIDER: 'mock', OPENAI_API_KEY: '', WHATSAPP_ACCESS_TOKEN: 'test-token', WHATSAPP_PHONE_NUMBER_ID: 'test-phone', WHATSAPP_AUTOREPLY_ENABLED: 'true', WHATSAPP_CONTROLLED_MODE: 'false', META_APP_SECRET: 'test-secret' }, encoding: 'utf8', timeout: 15_000 });
    assert.equal(result.status, 0, result.stderr + '\n' + result.stdout);
    const observed = JSON.parse(result.stdout.trim().split('\n').at(-1));
    assert.deepEqual({ ...observed, requests: undefined }, { inbound: true, outbound: 1, outbox: 1, messageStatus: 'sent', outboxStatus: 'sent', requests: undefined, handoff: 'assistant' });
    assert.ok(observed.requests >= 2, `expected typing and message calls, got ${observed.requests}`);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});
