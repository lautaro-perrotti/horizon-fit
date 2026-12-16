import { loadState, mutate, helpers } from '../store.js';
import { config } from '../config.js';
import { isWhatsAppRecipientAllowed, mergeWhatsAppInboundIdentity } from '../channels/whatsapp-identifiers.js';
import { supersedePendingAssistantReplies } from './reply-queue.js';
import { canonicalInbound } from './input-gateway.js';
import { captureCommercialFacts } from './crm.js';
import { appendAutomationEvent } from './automations.js';
import { hasExplicitHumanRequest } from './conversation-state.js';

const pending = new Map();
const running = new Set();
const runAgentForConversation = async (args) => { const { runAgent } = await import('../agent.js'); return runAgent(args); };

export function pendingInboundBatch(state, conversationId) {
  const conversation = state.conversations.find((item) => item.id === conversationId);
  if (!conversation?.agentPending || !conversation.assistantEnabled || conversation.humanState !== 'assistant') return [];
  if (state.integrations?.[conversation.channel]?.automationEnabled === false) return [];
  const ids = new Set(conversation.agentPendingMessageIds || []);
  const inbound = state.messages.filter((item) => item.conversationId === conversationId && item.direction === 'inbound' && !item.agentProcessedAt).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return ids.size ? inbound.filter((item) => ids.has(item.id)) : inbound.filter((item) => !conversation.agentLastProcessedMessageId || item.createdAt >= (state.messages.find((entry) => entry.id === conversation.agentLastProcessedMessageId)?.createdAt || ''));
}

async function processConversation(conversationId, tenantId, options = {}) {
  if (running.has(conversationId)) return;
  const batch = pendingInboundBatch(loadState(), conversationId);
  if (!batch.length) return;
  const initialConversation = loadState().conversations.find((item) => item.id === conversationId);
  if (initialConversation?.channel === 'whatsapp' && (!config.meta.autoReplyEnabled || (config.meta.controlledMode && !isWhatsAppRecipientAllowed(initialConversation, config.meta.allowedRecipients)))) return;
  const batchIds = new Set(batch.map((item) => item.id));
  running.add(conversationId);
  try {
    const conversation = loadState().conversations.find((item) => item.id === conversationId);
    const latestInbound = [...batch].reverse().find((item) => item.channel === 'whatsapp' && item.securityContext?.authenticatedWebhook === true && item.externalId);
    const settings = loadState().settings[tenantId] || {};
    if (conversation?.channel === 'whatsapp' && latestInbound && settings.showTypingIndicator !== false && !latestInbound.typingIndicatorRequestedAt) {
      mutate((state) => {
        const message = state.messages.find((item) => item.id === latestInbound.id);
        if (message) message.typingIndicatorRequestedAt = helpers.now();
        return state;
      });
      const { sendWhatsAppTypingIndicator } = await import('../meta.js');
      void sendWhatsAppTypingIndicator({ messageId: latestInbound.externalId, enabled: true }).catch(() => {});
    }
    await runAgentForConversation({ tenantId, conversationId, inboundText: batch.map((item) => item.text).join('\n'), inboundMessages: batch.map((item) => ({ id: item.id, text: item.text, type: item.type, createdAt: item.createdAt })), inboundMessageIds: batch.map((item) => item.id), settingsOverride: options.settingsOverride || null });
  }
  catch (error) { console.error(JSON.stringify({ event: 'agent_processing_error', conversationId, error: error.message })); }
  finally { running.delete(conversationId); if (pendingInboundBatch(loadState(), conversationId).some((item) => !batchIds.has(item.id))) scheduleAgent(conversationId, tenantId); }
}

function findOrCreateConversation({ tenantId, channel, externalUserId, phoneNumber, bsuid, parentBsuid, name }) {
  return mutate((state) => {
    const identifiers = [externalUserId, phoneNumber, bsuid].filter(Boolean);
    let contact = state.contacts.find((item) => item.tenantId === tenantId && (item.identities || []).some((identity) => identity.channel === channel && identifiers.includes(identity.externalUserId)));
    if (!contact && channel === 'whatsapp') contact = state.contacts.find((item) => item.tenantId === tenantId && (item.waId === phoneNumber || item.whatsappUserId === bsuid));
    const identities = [...new Set(identifiers)].map((identifier) => ({ channel, externalUserId: identifier, displayName: name || null }));
    if (!contact) {
      contact = { id: helpers.id('contact'), tenantId, name: name || externalUserId, phone: channel === 'whatsapp' ? (phoneNumber || null) : null, waId: channel === 'whatsapp' ? (phoneNumber || null) : null, whatsappUserId: channel === 'whatsapp' ? (bsuid || null) : null, tags: ['nuevo'], identities, createdAt: helpers.now(), lastInteractionAt: helpers.now() };
      state.contacts.push(contact);
    } else {
      contact.identities = contact.identities || [];
      for (const identity of identities) if (!contact.identities.some((item) => item.channel === channel && item.externalUserId === identity.externalUserId)) contact.identities.push(identity);
      if (name && !contact.name) contact.name = name;
      if (channel === 'whatsapp') { if (phoneNumber) { contact.phone = phoneNumber; contact.waId = phoneNumber; } if (bsuid) contact.whatsappUserId = bsuid; }
      contact.lastInteractionAt = helpers.now();
    }
    let conversation = state.conversations.find((item) => item.tenantId === tenantId && item.contactId === contact.id && item.channel === channel && item.status !== 'closed');
    if (!conversation) conversation = { id: helpers.id('conv'), tenantId, contactId: contact.id, channel, externalUserId, whatsappRecipient: channel === 'whatsapp' ? { phoneNumber: phoneNumber || null, bsuid: bsuid || null, parentBsuid: parentBsuid || null } : null, whatsappSendTarget: channel === 'whatsapp' ? { phoneNumber: phoneNumber || null, bsuid: bsuid || null } : null, status: 'open', assistantEnabled: true, humanState: 'assistant', unread: 0, summary: '', updatedAt: helpers.now() };
    else if (channel === 'whatsapp') {
      // This remains the observed identity. It may include Argentina's 9 and
      // must never replace a previously verified test destination.
      Object.assign(conversation, mergeWhatsAppInboundIdentity(conversation, { externalUserId, phoneNumber, bsuid, parentBsuid }));
    }
    if (!state.conversations.some((item) => item.id === conversation.id)) state.conversations.push(conversation);
    return conversation;
  });
}

export function ingestInboundMessage({ tenantId = config.tenantId, channel = 'simulator', externalUserId, waId, phoneNumber, bsuid, parentBsuid, name, text, messageId = helpers.id('event'), type = 'text', metadata = {}, securityContext = {}, providerTimestamp = null, replyReference = null }) {
  const canonical = canonicalInbound({ externalUserId, waId, phoneNumber, bsuid, text, messageId, type, providerTimestamp, replyReference }, { tenantId, channel, channelAccountId: channel === 'whatsapp' ? config.meta.phoneNumberId : null, authenticatedWebhook: securityContext.authenticatedWebhook === true });
  const identity = externalUserId || bsuid || phoneNumber || waId;
  if (!identity) throw new Error('externalUserId_required');
  const loaded = loadState();
  // A paused channel still accepts and persists inbound messages. Only the
  // automatic reply worker is paused, so no customer message is lost.
  const automationPaused = loaded.integrations?.[channel]?.automationEnabled === false;
  const existing = loaded.events.find((event) => event.id === messageId && event.channel === channel && (!event.tenantId || event.tenantId === tenantId));
  if (existing) return { duplicate: true, conversationId: existing.conversationId };
  const conversation = findOrCreateConversation({ tenantId, channel, externalUserId: identity, phoneNumber: phoneNumber || waId || null, bsuid: bsuid || null, parentBsuid: parentBsuid || null, name });
  const conversationWasCreated = !loaded.conversations.some((item) => item.id === conversation.id);
  const message = mutate((state) => {
    const item = { id: helpers.id('msg'), tenantId, conversationId: conversation.id, externalId: messageId, direction: 'inbound', channel, channelAccountId: canonical.channelAccountId, type, text: canonical.messageContent.originalText, status: 'received', metadata, securityContext: canonical.securityContext, providerTimestamp: canonical.providerTimestamp, replyReference: canonical.replyReference, traceId: canonical.traceId, schemaVersion: canonical.schemaVersion, createdAt: canonical.receivedAt };
    state.messages.push(item);
    const current = state.conversations.find((entry) => entry.id === conversation.id);
    const explicitHumanRequest = hasExplicitHumanRequest(item.text);
    // A pending handoff is a request waiting for an operator, not a permanent
    // mute. If the customer continues with a normal message and no operator
    // has taken ownership, return control to the assistant for this turn.
    if (current.humanState === 'pending' && !explicitHumanRequest) {
      current.assistantEnabled = true;
      current.humanState = 'assistant';
      current.status = 'open';
      current.handoffState = 'assistant_active';
      current.handoffResumedAt = item.createdAt;
      current.handoffResumeReason = 'customer_continued_without_operator';
      current.audit ||= [];
      current.audit.push({ id: helpers.id('audit'), tenantId, conversationId: current.id, action: 'assistant_resumed_after_pending_handoff', actor: 'system', createdAt: item.createdAt });
    }
    if (current.status === 'resolved' || current.status === 'closed') {
      current.status = 'open';
      if (current.humanState !== 'human') { current.assistantEnabled = true; current.humanState = 'assistant'; }
    }
    current.unread = (current.unread || 0) + 1;
    current.updatedAt = item.createdAt;
    current.agentPending = true;
    current.agentPendingSince = item.createdAt;
    current.agentPendingMessageIds = [...new Set([...(current.agentPendingMessageIds || []), item.id])];
    captureCommercialFacts(state, current, item);
    supersedePendingAssistantReplies(state, conversation.id);
    if (conversationWasCreated) appendAutomationEvent(state, 'conversation.created', { conversationId: conversation.id, customerId: `customer_${current.contactId}`, channel }, { tenantId, entityType: 'conversation', entityId: conversation.id, source: channel });
    appendAutomationEvent(state, 'message.received', { conversationId: conversation.id, customerId: `customer_${current.contactId}`, messageId: item.id, channel, text: item.text }, { tenantId, entityType: 'message', entityId: item.id, source: channel });
    state.events.push({ id: messageId, tenantId, canonicalEventId: canonical.eventId, traceId: canonical.traceId, type: 'inbound_message', channel, conversationId: conversation.id, createdAt: item.createdAt });
    if (channel === 'whatsapp') state.meta = { ...(state.meta || {}), lastEventAt: item.createdAt, lastReceivedMessageAt: item.createdAt, lastError: null };
    state.integrations[channel] = { ...(state.integrations[channel] || {}), lastEventAt: item.createdAt, lastReceivedMessageAt: item.createdAt, lastError: null };
    return item;
  });
  scheduleAgent(conversation.id, tenantId);
  return { duplicate: false, conversationId: conversation.id, messageId: message.id, automationPaused };
}

export function scheduleAgent(conversationId, tenantId = config.tenantId) {
  if (pending.has(conversationId)) clearTimeout(pending.get(conversationId));
  const delay = Number(process.env.MESSAGE_DEBOUNCE_MS || loadState().settings[tenantId]?.debounceMs || config.debounceMs);
  pending.set(conversationId, setTimeout(() => { pending.delete(conversationId); processConversation(conversationId, tenantId); }, delay));
}

export function flushConversation(conversationId, tenantId = config.tenantId, options = {}) {
  if (pending.has(conversationId)) { clearTimeout(pending.get(conversationId)); pending.delete(conversationId); }
  return processConversation(conversationId, tenantId, options);
}

export function recoverPendingAgents(tenantId = config.tenantId) {
  const state = loadState();
  for (const conversation of state.conversations.filter((item) => item.tenantId === tenantId && item.agentPending && item.assistantEnabled && item.humanState === 'assistant' && state.integrations?.[item.channel]?.automationEnabled !== false)) scheduleAgent(conversation.id, tenantId);
}
