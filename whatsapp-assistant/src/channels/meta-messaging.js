import crypto from 'node:crypto';

function graphUrl(host, version, pathname) {
  return `https://${host}/${version}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
}

export function verifyChallenge(url, verifyToken) {
  return url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === verifyToken ? url.searchParams.get('hub.challenge') : null;
}

export function verifySignature(rawBody, signature, appSecret) {
  if (!appSecret) return false;
  if (!signature?.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const actual = signature.slice(7);
  return actual.length === expected.length && crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

export async function graphRequest({ host, version, token, pathname, method = 'GET', body }) {
  const response = await fetch(graphUrl(host, version, pathname), { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || `Meta Graph API ${response.status}`);
  return data;
}

export async function sendMetaText({ host, version, token, accountId, recipientId, text, messagingType = null }) {
  if (!token || !accountId) throw new Error('Faltan credenciales del canal Meta');
  return graphRequest({ host, version, token, pathname: `/${accountId}/messages`, method: 'POST', body: { recipient: { id: recipientId }, ...(messagingType ? { messaging_type: messagingType } : {}), message: { text } } });
}

export function normalizeMessagingEvents(payload, { channel, accountId }) {
  const events = [];
  for (const entry of payload.entry || []) for (const event of entry.messaging || []) {
    const entryAccountId = entry.id ? String(entry.id) : null;
    const recipientAccountId = event.recipient?.id ? String(event.recipient.id) : null;
    if (accountId && ((entryAccountId && entryAccountId !== String(accountId)) || (recipientAccountId && recipientAccountId !== String(accountId)))) continue;
    const message = event.message || {};
    if (!event.sender?.id || message.is_echo || event.is_echo) continue;
    const attachmentText = (message.attachments || []).map((attachment) => attachment.type ? `[${attachment.type}]` : '').filter(Boolean).join(' ');
    const postbackText = event.postback?.title || event.postback?.payload || '';
    const text = message.text || attachmentText || postbackText;
    if (!text) continue;
    events.push({ channel, externalUserId: String(event.sender.id), externalMessageId: message.mid || event.message?.mid || `${channel}:${event.sender.id}:${event.timestamp || Date.now()}`, text, type: message.text ? 'text' : event.postback ? 'postback' : 'attachment', metadata: { provider: 'meta', accountId, timestamp: event.timestamp || null, attachments: message.attachments || [], postback: event.postback || null, referral: event.referral || null, recipientId: recipientAccountId || entryAccountId } });
  }
  return events;
}

export function safeMetaDiagnostics({ configured, accountId, apiMode, host, permissions = [], webhookConfigured = false }) {
  return { connectionStatus: configured ? 'configured_not_checked' : 'not_configured', authenticated: false, credentialsConfigured: Boolean(configured), webhookConfigured: Boolean(webhookConfigured), accountId: accountId || null, apiMode: apiMode || null, host, permissions };
}

export { graphUrl };
