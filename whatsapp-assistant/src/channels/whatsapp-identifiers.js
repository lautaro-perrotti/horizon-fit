const BSUID_PATTERN = /^[A-Z]{2}(?:\.ENT)?\.[A-Za-z0-9]+$/;

export function isWhatsAppBsuid(value) {
  return typeof value === 'string' && BSUID_PATTERN.test(value.trim());
}

export function normalizeWhatsAppPhone(value) {
  if (value === undefined || value === null || isWhatsAppBsuid(value)) return null;
  const raw = String(value).trim();
  const digits = raw.replace(/\D/g, '');
  if (!digits || digits.length < 7) return null;
  return digits.startsWith('00') ? digits.slice(2) : digits;
}

export function resolveWhatsAppIdentifiers(message = {}, contact = {}) {
  const phoneNumber = normalizeWhatsAppPhone(message.from) || normalizeWhatsAppPhone(contact.wa_id);
  const bsuid = [message.from_user_id, contact.user_id, message.from].find(isWhatsAppBsuid) || null;
  const parentBsuid = [message.from_parent_user_id, contact.parent_user_id].find(isWhatsAppBsuid) || null;
  return { externalUserId: bsuid || phoneNumber || message.from || message.from_user_id || null, phoneNumber, bsuid, parentBsuid };
}

export function buildWhatsAppSendTarget({ phoneNumber, bsuid } = {}) {
  const to = normalizeWhatsAppPhone(phoneNumber);
  return { ...(to ? { to } : {}), ...(isWhatsAppBsuid(bsuid) ? { recipient: bsuid } : {}) };
}

// The contact identity observed in a webhook is not necessarily the destination
// authorized by Meta's test sandbox. Keep the verified association authoritative
// for test sends while retaining the observed phone/BSUID for identity matching.
export function resolveWhatsAppSendIdentifiers({ conversation = {}, contact = {} } = {}) {
  const verified = conversation.whatsappTestAssociation?.environment === 'test' ? conversation.whatsappTestAssociation : null;
  const configured = verified || conversation.whatsappSendTarget || conversation.whatsappRecipient || {};
  return {
    phoneNumber: configured.phoneNumber || contact.waId || null,
    bsuid: configured.bsuid || contact.whatsappUserId || null,
    source: verified ? 'verified_test_association' : conversation.whatsappSendTarget ? 'conversation_send_target' : 'observed_identity',
  };
}

export function isWhatsAppRecipientAllowed(conversation = {}, allowedRecipients = []) {
  const allowlist = (allowedRecipients || []).map((value) => String(value || '').trim()).filter(Boolean);
  // Controlled mode must fail closed. An empty allowlist is not an implicit
  // permission to contact every WhatsApp user.
  if (!allowlist.length) return false;
  const candidates = [
    conversation.externalUserId,
    conversation.whatsappRecipient?.phoneNumber,
    conversation.whatsappRecipient?.bsuid,
    conversation.whatsappTestAssociation?.phoneNumber,
    conversation.whatsappTestAssociation?.bsuid,
  ].filter(Boolean);
  return allowlist.some((allowed) => candidates.some((candidate) => {
    if (isWhatsAppBsuid(allowed) || isWhatsAppBsuid(candidate)) return allowed === candidate;
    const allowedPhone = normalizeWhatsAppPhone(allowed);
    const candidatePhone = normalizeWhatsAppPhone(candidate);
    if (!allowedPhone || !candidatePhone) return false;
    const variants = (value) => new Set([
      value,
      value.startsWith('549') ? `54${value.slice(3)}` : value,
      value.startsWith('54') && !value.startsWith('549') ? `549${value.slice(2)}` : value,
    ]);
    return [...variants(allowedPhone)].some((value) => variants(candidatePhone).has(value));
  }));
}

export function mergeWhatsAppInboundIdentity(conversation = {}, { externalUserId, phoneNumber, bsuid, parentBsuid } = {}) {
  const next = { ...conversation, externalUserId: externalUserId || conversation.externalUserId };
  next.whatsappRecipient = { ...(conversation.whatsappRecipient || {}), ...(phoneNumber ? { phoneNumber } : {}), ...(bsuid ? { bsuid } : {}), ...(parentBsuid ? { parentBsuid } : {}) };
  const verified = conversation.whatsappTestAssociation?.environment === 'test' ? conversation.whatsappTestAssociation : null;
  if (verified?.phoneNumber || verified?.bsuid) next.whatsappSendTarget = { phoneNumber: verified.phoneNumber || null, bsuid: verified.bsuid || null, source: 'verified_test_association' };
  else if (!conversation.whatsappSendTarget) next.whatsappSendTarget = { phoneNumber: phoneNumber || null, bsuid: bsuid || null, source: 'observed_identity' };
  return next;
}
