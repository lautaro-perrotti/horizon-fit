const CHANNELS = new Set(['whatsapp', 'instagram', 'messenger', 'webchat', 'simulator']);
const STATUSES = new Set(['open', 'pending', 'human', 'resolved', 'closed']);

const normalizeIntentText = (value = '') => String(value || '').toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// A complaint, insult or isolated claim must stay inside the assistant flow.
// Only an explicit request for a person creates a human handoff.
export function hasExplicitHumanRequest(text = '') {
  const value = normalizeIntentText(text).replace(/[¿¡]/g, '').trim();
  return [
    /\b(?:quiero|necesito|podria|puedo)\s+(?:hablar|comunicarme)\s+con\s+(?:una?\s+)?(?:persona|humano|asesor|vendedor|alguien|el equipo)\b/,
    /\b(?:hablar|comunicarme)\s+con\s+(?:una?\s+)?(?:persona|humano|asesor|vendedor|alguien|el equipo)\b/,
    /\b(?:pasame|derivame|comun?icame|poneme)\s+con\s+(?:una?\s+)?(?:persona|humano|asesor|vendedor|alguien|el equipo)\b/,
    /\b(?:quiero|necesito)\s+(?:una?\s+)?(?:persona|humano|asesor|vendedor)\b/,
    /\batencion\s+(?:humana|de una persona)\b/,
  ].some((pattern) => pattern.test(value));
}

export function displayChannel(conversation, messages = []) {
  const latest = [...messages].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
  const latestSimulated = [...messages].filter((message) => message.metadata?.simulatedChannel).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
  const simulated = latestSimulated?.metadata?.simulatedChannel || conversation?.simulatedChannel;
  return CHANNELS.has(simulated) && simulated !== 'simulator' ? simulated : conversation?.channel || latest?.channel || 'simulator';
}

export function normalizeConversationState(conversation) {
  const item = conversation;
  item.status = STATUSES.has(item.status) ? item.status : (item.humanState === 'pending' ? 'pending' : 'open');
  item.humanState = ['assistant', 'pending', 'human'].includes(item.humanState) ? item.humanState : (item.assistantEnabled === false ? 'human' : 'assistant');
  item.assistantEnabled = item.assistantEnabled !== false && item.status !== 'closed' && item.status !== 'resolved';
  item.handoffState = item.handoffState || (item.humanState === 'pending' ? 'human_requested' : item.humanState === 'human' ? 'human_assigned' : item.status === 'resolved' ? 'human_resolved' : 'assistant_active');
  item.unread = Number(item.unread || 0);
  item.assignedTo ??= null;
  return item;
}

export function applyConversationAction(conversation, action, now = new Date().toISOString()) {
  normalizeConversationState(conversation);
  if (action === 'takeover' || action === 'pause') {
    conversation.assistantEnabled = false;
    conversation.humanState = 'human';
    conversation.status = 'open';
    conversation.handoffState = 'human_assigned';
    conversation.handoffTakenAt = now;
  } else if (action === 'handoff') {
    conversation.assistantEnabled = false;
    conversation.humanState = 'pending';
    conversation.status = 'pending';
    conversation.handoffState = 'human_requested';
    conversation.handoffRequestedAt = conversation.handoffRequestedAt || now;
  } else if (action === 'reactivate') {
    conversation.assistantEnabled = true;
    conversation.humanState = 'assistant';
    conversation.status = 'open';
    conversation.handoffState = 'assistant_active';
    conversation.handoffResumedAt = now;
  } else if (action === 'resolve') {
    conversation.assistantEnabled = false;
    conversation.status = 'resolved';
    conversation.handoffState = 'human_resolved';
    conversation.handoffResolvedAt = now;
  } else if (action === 'reopen') {
    conversation.status = 'open';
    conversation.assistantEnabled = false;
    conversation.humanState = 'human';
    conversation.handoffState = 'human_assigned';
  } else if (action === 'close') {
    conversation.assistantEnabled = false;
    conversation.status = 'closed';
    conversation.handoffState = 'closed';
  } else throw new Error(`unsupported_conversation_action:${action}`);
  conversation.updatedAt = now;
  return conversation;
}

export function matchesConversationFilters(item, { q = '', channel = '', status = '', operator = '', tag = '', content = '' } = {}) {
  const query = String(q || '').trim().toLowerCase();
  const text = String(content || '').toLowerCase();
  const haystack = `${item.contact?.name || ''} ${item.contact?.phone || ''} ${item.contact?.email || ''} ${item.summary || ''} ${text}`.toLowerCase();
  const statusMatch = !status || (status === 'pending' ? item.status === 'pending' || item.humanState === 'pending' : status === 'human' ? item.humanState === 'human' : item.status === status);
  const channelMatch = !channel || item.channel === channel;
  const operatorMatch = !operator || item.assignedTo === operator;
  const tagMatch = !tag || (item.contact?.tags || []).includes(tag);
  return statusMatch && channelMatch && operatorMatch && tagMatch && (!query || haystack.includes(query));
}

export function conversationProfile(conversation, { messages = [], contact = null, lead = null, notes = [], outbox = [], alerts = [], feedback = [] } = {}) {
  const productRefs = messages.flatMap((message) => message.productRefs || message.metadata?.productRefs || []).filter(Boolean);
  const preferences = conversation?.commercialContext?.preferences || conversation?.preferences || [];
  return {
    identities: contact?.identities || [],
    productsMentioned: [...new Set(productRefs)],
    preferences: Array.isArray(preferences) ? [...new Set(preferences)] : preferences,
    notes,
    lead,
    alerts: alerts.filter((item) => item.conversationId === conversation?.id),
    delivery: outbox.map((item) => ({ id: item.id, status: item.status, error: item.errorInfo || null, updatedAt: item.statusAt || item.createdAt })),
    feedback: feedback.filter((item) => item.messageId && messages.some((message) => message.id === item.messageId)),
  };
}

export const testing = { displayChannel, normalizeConversationState, applyConversationAction, matchesConversationFilters, conversationProfile, hasExplicitHumanRequest };
