const warnedFields = new Set();

function describe(value) {
  return {
    receivedType: value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value,
    receivedIsArray: Array.isArray(value),
    receivedKeys: value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value).slice(0, 12) : undefined,
  };
}

export function normalizeListField(value, field, { conversationId = null, endpoint = null } = {}) {
  if (Array.isArray(value)) return value;
  if (value === null || value === undefined) return [];
  const warningKey = `${endpoint || 'dashboard'}:${conversationId || 'unknown'}:${field}`;
  if (!warnedFields.has(warningKey)) {
    warnedFields.add(warningKey);
    console.error(JSON.stringify({ event: 'dashboard_data_contract_inconsistency', field, conversationId, endpoint, ...describe(value) }));
  }
  if (typeof value === 'string') return value.trim() ? [value] : [];
  if (value && typeof value === 'object') {
    if (field.endsWith('preferences')) return Object.entries(value).map(([key, item]) => `${key}: ${typeof item === 'string' ? item : JSON.stringify(item)}`);
    return Object.values(value);
  }
  return [];
}

export function normalizeConversationPayload(payload, { conversationId = payload?.id || null, endpoint = '/api/conversations/:id' } = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    console.error(JSON.stringify({ event: 'dashboard_data_contract_inconsistency', field: 'conversation', conversationId, endpoint, ...describe(payload) }));
    return null;
  }
  const contact = payload.contact && typeof payload.contact === 'object' && !Array.isArray(payload.contact) ? payload.contact : {};
  const profile = payload.profile && typeof payload.profile === 'object' && !Array.isArray(payload.profile) ? payload.profile : {};
  return {
    ...payload,
    messages: normalizeListField(payload.messages, 'messages', { conversationId, endpoint }),
    outbox: normalizeListField(payload.outbox, 'outbox', { conversationId, endpoint }),
    notes: normalizeListField(payload.notes, 'notes', { conversationId, endpoint }),
    contact: { ...contact, tags: normalizeListField(contact.tags, 'contact.tags', { conversationId, endpoint }), identities: normalizeListField(contact.identities, 'contact.identities', { conversationId, endpoint }) },
    profile: {
      ...profile,
      identities: normalizeListField(profile.identities, 'profile.identities', { conversationId, endpoint }),
      productsMentioned: normalizeListField(profile.productsMentioned, 'profile.productsMentioned', { conversationId, endpoint }),
      preferences: normalizeListField(profile.preferences, 'profile.preferences', { conversationId, endpoint }),
      notes: normalizeListField(profile.notes, 'profile.notes', { conversationId, endpoint }),
      delivery: normalizeListField(profile.delivery, 'profile.delivery', { conversationId, endpoint }),
      alerts: normalizeListField(profile.alerts, 'profile.alerts', { conversationId, endpoint }),
      feedback: normalizeListField(profile.feedback, 'profile.feedback', { conversationId, endpoint }),
    },
  };
}

export function normalizeConversationList(payload, { endpoint = '/api/conversations' } = {}) {
  if (!Array.isArray(payload)) {
    console.error(JSON.stringify({ event: 'dashboard_data_contract_inconsistency', field: 'conversations', endpoint, ...describe(payload) }));
    return [];
  }
  return payload.map((item) => normalizeConversationPayload(item, { conversationId: item?.id || null, endpoint })).filter(Boolean);
}
