import { config } from '../config.js';
import { helpers, loadState, mutate, mutateIfChanged } from '../store.js';

const MAX_ATTEMPTS = 3;
const retryDelayMs = (attempts) => Math.min(30 * 60_000, 5_000 * (2 ** Math.max(0, attempts - 1)));

function configured() {
  return Boolean(config.telegram.enabled && config.telegram.botToken && config.telegram.chatId);
}

export function telegramStatus() {
  const state = loadState();
  const queue = state.telegramAlerts.filter((item) => item.tenantId === config.tenantId);
  return {
    enabled: config.telegram.enabled,
    configured: Boolean(config.telegram.botToken && config.telegram.chatId),
    active: configured(),
    dashboardUrlConfigured: Boolean(config.telegram.dashboardUrl),
    queue: {
      pending: queue.filter((item) => ['pending', 'retry_pending'].includes(item.status)).length,
      sending: queue.filter((item) => item.status === 'sending').length,
      sent: queue.filter((item) => item.status === 'sent').length,
      failed: queue.filter((item) => item.status === 'failed').length,
    },
    lastAlertAt: queue.at(-1)?.createdAt || null,
  };
}

export function enqueueTelegramAlertInState(state, {
  tenantId = config.tenantId,
  conversationId = null,
  type = 'human_handoff',
  title = 'Horizon Fit necesita atención',
  text,
  dedupeKey,
  metadata = {},
} = {}) {
  state.telegramAlerts ||= [];
  const key = String(dedupeKey || `${type}:${conversationId || 'workspace'}`);
  const existing = state.telegramAlerts.find((item) => item.tenantId === tenantId && item.dedupeKey === key && ['pending', 'retry_pending', 'sending', 'sent'].includes(item.status));
  if (existing) return { item: existing, created: false };
  const item = {
    id: helpers.id('telegram'), tenantId, conversationId, type, title,
    text: String(text || title).slice(0, 3_000), dedupeKey: key, metadata,
    status: 'pending', attempts: 0, nextAttemptAt: helpers.now(), error: null,
    createdAt: helpers.now(), sentAt: null,
  };
  state.telegramAlerts.push(item);
  return { item, created: true };
}

export function enqueueTelegramAlert(args) {
  return mutate((state) => enqueueTelegramAlertInState(state, args));
}

async function sendTelegram(item) {
  const response = await fetch(`https://api.telegram.org/bot${config.telegram.botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: config.telegram.chatId, text: `${item.title}\n\n${item.text}${config.telegram.dashboardUrl ? `\n\n${config.telegram.dashboardUrl}` : ''}`, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok !== true) {
    const error = new Error(`telegram_http_${response.status}`);
    error.code = body.error_code || response.status;
    throw error;
  }
  return body;
}

export async function processTelegramQueue() {
  if (!configured()) return { processed: false, reason: 'not_configured' };
  const now = Date.now();
  const candidate = loadState().telegramAlerts.find((item) => item.tenantId === config.tenantId && ['pending', 'retry_pending'].includes(item.status) && new Date(item.nextAttemptAt || 0).getTime() <= now);
  if (!candidate) return { processed: false, reason: 'empty' };
  let claimed = false;
  mutateIfChanged((state) => {
    const item = state.telegramAlerts.find((entry) => entry.id === candidate.id && ['pending', 'retry_pending'].includes(entry.status));
    if (!item) return state;
    item.status = 'sending'; item.attempts = Number(item.attempts || 0) + 1; item.updatedAt = helpers.now(); claimed = true;
    return state;
  });
  if (!claimed) return { processed: false, reason: 'claimed_elsewhere' };
  try {
    await sendTelegram(candidate);
    mutateIfChanged((state) => {
      const item = state.telegramAlerts.find((entry) => entry.id === candidate.id);
      if (item) { item.status = 'sent'; item.sentAt = helpers.now(); item.updatedAt = item.sentAt; item.error = null; }
      return state;
    });
    return { processed: true, status: 'sent', id: candidate.id };
  } catch (error) {
    mutateIfChanged((state) => {
      const item = state.telegramAlerts.find((entry) => entry.id === candidate.id);
      if (item) {
        item.status = item.attempts >= MAX_ATTEMPTS ? 'failed' : 'retry_pending';
        item.nextAttemptAt = new Date(Date.now() + retryDelayMs(item.attempts)).toISOString();
        item.error = { kind: 'telegram', message: String(error.message || 'telegram_error').slice(0, 200), code: error.code || null, at: helpers.now() };
        item.updatedAt = helpers.now();
      }
      return state;
    });
    return { processed: true, status: 'failed', id: candidate.id, retryable: candidate.attempts < MAX_ATTEMPTS };
  }
}

export async function sendTelegramTest() {
  if (!configured()) return { ok: false, error: 'telegram_not_configured', status: telegramStatus() };
  const result = enqueueTelegramAlert({ type: 'test', title: 'Horizon Fit · prueba de alertas', text: 'La cola de alertas está conectada.', dedupeKey: `test:${Date.now()}` });
  const delivery = await processTelegramQueue();
  return { ok: delivery.status === 'sent', delivery, status: telegramStatus(), alertId: result.item.id };
}

export function startTelegramWorker() {
  const timer = setInterval(() => { void processTelegramQueue(); }, 5_000);
  timer.unref?.();
  return () => clearInterval(timer);
}

export const testing = { retryDelayMs, enqueueTelegramAlertInState, MAX_ATTEMPTS };
