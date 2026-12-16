import { loadState, mutate, helpers } from './store.js';
import { config } from './config.js';
import { getChannelAdapter } from './channels/index.js';
import { resolveWhatsAppSendIdentifiers } from './channels/whatsapp-identifiers.js';
import { classifyExternalError, MAX_ATTEMPTS, nextRetryAt } from './reliability.js';
import { acceptsDeliveryStatus } from './core/delivery-state.js';
import { syncCommercialContextDelivery } from './core/context-builder.js';

const active = new Set();
const workerIntervalMs = 1_000;

function update(messageId, patch) {
  return mutate((state) => {
    const message = state.messages.find((item) => item.id === messageId);
    const outbox = state.outbox.find((item) => item.messageId === messageId);
    if (message && acceptsDeliveryStatus(message.status, patch.status)) { Object.assign(message, patch); syncCommercialContextDelivery(state, messageId, patch.status); }
    if (outbox && acceptsDeliveryStatus(outbox.status, patch.status)) Object.assign(outbox, patch);
    return { message, outbox };
  });
}

function findItem(messageId) {
  const state = loadState();
  return { state, item: state.outbox.find((entry) => entry.messageId === messageId), message: state.messages.find((entry) => entry.id === messageId) };
}

function terminal(status) {
  return ['sent', 'delivered', 'read', 'simulated'].includes(status);
}

export async function dispatchOutbound({ messageId, tenantId = config.tenantId, conversationId, channel, to, recipient, text }) {
  if (!messageId || active.has(messageId)) return { skipped: true, reason: 'in_flight' };
  const current = findItem(messageId);
  const outbox = current.item;
  const message = current.message;
  if (!outbox || !message) return { skipped: true, reason: 'not_found' };
  if (outbox.status === 'superseded') return { skipped: true, reason: 'superseded' };
  if (terminal(outbox.status) || terminal(message.status)) return { skipped: true, reason: 'already_delivered' };
  if (outbox.status === 'failed' && !outbox.retryRequested) return { skipped: true, reason: 'manual_retry_required' };
  if (outbox.notBefore && new Date(outbox.notBefore).getTime() > Date.now()) return { queued: true, reason: 'reply_delay' };
  const scheduledConversation = current.state.conversations.find((item) => item.id === outbox.conversationId);
  if (outbox.source === 'assistant' && (!scheduledConversation?.assistantEnabled || scheduledConversation.humanState !== 'assistant') && !(outbox.allowAfterHandoff && scheduledConversation?.humanState === 'pending')) {
    update(messageId, { status: 'superseded' });
    return { skipped: true, reason: 'human_control' };
  }

  active.add(messageId);
  const attempt = Math.max(0, Number(outbox.attempts || 0)) + 1;
  const sendChannel = channel || message.channel || outbox.channel;
  const conversation = current.state.conversations.find((item) => item.id === conversationId || item.id === outbox.conversationId);
  const contact = conversation ? current.state.contacts.find((item) => item.id === conversation.contactId) : null;
  const whatsappIdentifiers = sendChannel === 'whatsapp' ? resolveWhatsAppSendIdentifiers({ conversation: conversation || {}, contact: contact || {} }) : null;
  const resolvedTo = whatsappIdentifiers?.phoneNumber || (to ?? outbox.to);
  const resolvedRecipient = whatsappIdentifiers?.bsuid || (recipient ?? outbox.recipient);
  update(messageId, { status: 'sending', attempts: attempt, retryRequested: false, lastAttemptAt: helpers.now() });
  if (sendChannel === 'whatsapp' && (resolvedTo !== outbox.to || resolvedRecipient !== outbox.recipient)) update(messageId, { to: resolvedTo, recipient: resolvedRecipient, destinationSource: whatsappIdentifiers.source });
  const adapter = getChannelAdapter(sendChannel);
  try {
    if (!adapter?.sendText) {
      update(messageId, { status: 'simulated', sentAt: helpers.now(), error: null, errorInfo: null, nextAttemptAt: null });
      return { ok: true, status: 'simulated', attempts: attempt };
    }
    const result = await adapter.sendText({ tenantId, conversationId, messageId, to: resolvedTo, recipient: resolvedRecipient, text: text ?? outbox.text });
    update(messageId, { status: 'sent', attempts: attempt, sentAt: helpers.now(), error: null, errorInfo: null, nextAttemptAt: null });
    return { ok: true, status: 'sent', attempts: attempt, result };
  } catch (error) {
    const diagnostics = error.diagnostics || classifyExternalError(error, { service: sendChannel === 'whatsapp' ? 'graph' : sendChannel || 'channel' });
    const retryable = diagnostics.retryable && diagnostics.safeToRetry && attempt < MAX_ATTEMPTS;
    const patch = { status: retryable ? 'retry_pending' : 'failed', failedAt: helpers.now(), attempts: attempt, error: diagnostics.message, errorInfo: diagnostics, nextAttemptAt: retryable ? nextRetryAt(attempt) : null, retryRequested: false };
    update(messageId, patch);
    console.error(JSON.stringify({ event: 'outbox_delivery_error', messageId, channel: sendChannel, conversationId, attempts: attempt, ...diagnostics, queuedForRetry: retryable }));
    if (retryable) setTimeout(() => dispatchOutbound({ messageId, tenantId, conversationId, channel, to, recipient, text }).catch(() => {}), Math.max(50, new Date(patch.nextAttemptAt).getTime() - Date.now())).unref?.();
    return { ok: false, status: patch.status, error: diagnostics.message, diagnostics, attempts: attempt };
  } finally {
    active.delete(messageId);
  }
}

export async function enqueueOutbound(payload) {
  return dispatchOutbound(payload);
}

export async function retryOutbound(messageId, scope = {}) {
  const current = findItem(messageId);
  if (!current.item) return { ok: false, error: 'outbox_not_found' };
  if (!canRetryOutboxItem(current.item, scope)) return { ok: false, error: 'outbox_not_found' };
  if (current.item.status === 'superseded') return { ok: false, error: 'superseded' };
  if (terminal(current.item.status)) return { ok: true, skipped: true, reason: 'already_delivered' };
  update(messageId, { status: 'pending_send', retryRequested: true, nextAttemptAt: null });
  return dispatchOutbound({ messageId, tenantId: current.item.tenantId, conversationId: current.item.conversationId, channel: current.item.channel, to: current.item.to, recipient: current.item.recipient, text: current.item.text });
}

export function canRetryOutboxItem(item, scope = {}) {
  return Boolean(item && (!scope.tenantId || item.tenantId === scope.tenantId) && (!scope.conversationId || item.conversationId === scope.conversationId));
}

function recoverInterruptedSends() {
  const state = loadState();
  const interrupted = state.outbox.filter((item) => item.status === 'sending' && item.attempts < MAX_ATTEMPTS);
  if (!interrupted.length) return;
  mutate((current) => { for (const item of current.outbox.filter((entry) => interrupted.some((candidate) => candidate.id === entry.id))) Object.assign(item, { status: 'failed', retryRequested: false, error: 'Proceso reiniciado durante el envío', errorInfo: { service: item.channel === 'whatsapp' ? 'graph' : item.channel, kind: 'ambiguous', message: 'Proceso reiniciado durante el envío', ambiguous: true, safeToRetry: false, at: helpers.now() } }); return current; });
}

export function processDueOutbox() {
  const now = Date.now();
  const state = loadState();
  for (const item of state.outbox.filter((entry) => ['pending_send', 'retry_pending'].includes(entry.status) && (!entry.notBefore || new Date(entry.notBefore).getTime() <= now) && (!entry.nextAttemptAt || new Date(entry.nextAttemptAt).getTime() <= now) && (entry.attempts || 0) < MAX_ATTEMPTS)) {
    dispatchOutbound({ messageId: item.messageId, tenantId: item.tenantId, conversationId: item.conversationId, channel: item.channel, to: item.to, recipient: item.recipient, text: item.text }).catch(() => {});
  }
}

export function startOutboxWorker() {
  recoverInterruptedSends();
  processDueOutbox();
  const timer = setInterval(processDueOutbox, workerIntervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

export const testing = { terminal, shouldDispatch: (status, inFlight = false) => !inFlight && !terminal(status) };
