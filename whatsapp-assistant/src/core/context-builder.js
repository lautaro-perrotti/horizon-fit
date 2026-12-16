import { catalogFamily, catalogIntent, garmentCategory, parseCommercialIntent } from './commercial-intent.js';

export const CONTEXT_TTL_MS = 30 * 60_000;
const DELIVERED_CONTEXT_STATUSES = new Set(['delivered', 'read', 'simulated']);

const normalize = (value = '') => String(value || '').toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// These are structural signals, not product-specific exceptions. They let a
// short answer inherit the active commercial turn without turning every new
// question into a continuation of the previous topic.
export function isCommercialReferenceLike(text = '') {
  const value = normalize(text).trim();
  const words = value.split(/\s+/).filter(Boolean);
  if (!value || words.length > 8) return false;
  return parseCommercialIntent(text).relative
    || /^(?:que\s+)?(?:no sea|sin)\b/.test(value)
    || /\b(?:talle|color|variante|stock|precio|cuota|cuotas)\b/.test(value);
}

export function isDeliveredOutbound(message) {
  if (message.direction !== 'outbound') return false;
  const accepted = message.channel === 'whatsapp' ? ['delivered', 'read'] : ['sent', 'delivered', 'read', 'simulated'];
  return accepted.includes(message.status);
}

export function syncCommercialContextDelivery(state, messageId, status) {
  if (!DELIVERED_CONTEXT_STATUSES.has(status) && status !== 'sent' && status !== 'failed' && status !== 'retry_pending') return;
  const message = state.messages.find((item) => item.id === messageId);
  if (!message?.referenceCollection || !message.turnId) return;
  const conversation = state.conversations.find((item) => item.id === message.conversationId && item.tenantId === message.tenantId);
  if (!conversation?.commercialContext || conversation.commercialContext.turnId !== message.turnId) return;
  conversation.commercialContext.deliveryStatus = status;
  if (DELIVERED_CONTEXT_STATUSES.has(status)) conversation.commercialContext.deliveredAt = conversation.commercialContext.deliveredAt || message.statusAt || message.sentAt || message.createdAt;
}

function collectionFrom(message) {
  if (!isDeliveredOutbound(message)) return null;
  const refs = message.referenceCollection?.items || message.productRefs;
  return refs?.length ? {
    turnId: message.referenceCollection?.turnId || message.turnId || null, refs,
    ...(message.referenceCollection?.anchorTurnId ? { anchorTurnId: message.referenceCollection.anchorTurnId } : {}),
  } : null;
}

export function buildTurnContext({ text, history = [], independent = false, now = Date.now(), intent = null, previous = null, tenantId, conversationId }) {
  const requested = intent || parseCommercialIntent(text);
  const saved = previous && Number(previous.expiresAt) > now && !independent && (!previous.deliveryStatus || DELIVERED_CONTEXT_STATUSES.has(previous.deliveryStatus)) ? previous : null;
  const scopeMatches = (message) => (!tenantId || message.tenantId === tenantId) && (!conversationId || message.conversationId === conversationId);
  const delivered = history.filter((message) => scopeMatches(message) && (message.direction === 'inbound' || isDeliveredOutbound(message)));
  const lastOutbound = [...delivered].reverse().find((message) => message.direction === 'outbound');
  const shortReply = String(text || '').trim().split(/\s+/).length <= 5;
  const recent = lastOutbound && now - new Date(lastOutbound.createdAt || 0).getTime() < CONTEXT_TTL_MS;
  const question = recent ? lastOutbound.text?.match(/[^?\n]{1,180}\?\s*$/u)?.[0]?.trim() || null : null;
  const allRecommendations = !independent && (shortReply || requested.relative)
    ? delivered.filter((message) => {
      const created = new Date(message.createdAt || 0).getTime();
      return created <= now && now - created < CONTEXT_TTL_MS && created >= (saved?.collectionSince || 0);
    }).map(collectionFrom).filter(Boolean) : [];
  const latest = allRecommendations.at(-1);
  const anchor = latest?.anchorTurnId ? allRecommendations.find((item) => item.turnId === latest.anchorTurnId) : latest;
  const focused = requested.ordinal !== null || requested.kind === 'compare' ? anchor : latest;
  const recommendations = allRecommendations.slice(-2);
  const recentRefs = focused?.refs || [];
  const categories = new Set(recentRefs.map((ref) => ref.category || garmentCategory(ref.name)).filter(Boolean));
  const families = new Set(recentRefs.map((ref) => ref.family || catalogFamily(ref.name)).filter(Boolean));
  const priorCategory = saved?.category || (categories.size === 1 ? [...categories][0] : null);
  const priorFamily = saved?.family || (families.size === 1 ? [...families][0] : null);
  const reset = Boolean((requested.category && requested.category !== priorCategory) || (requested.family && requested.family !== priorFamily));
  const questionWords = String(question || '').toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((word) => word.length >= 4);
  const answerWords = String(text || '').toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const answersQuestion = answerWords.some((word) => questionWords.includes(word)) || /^\s*[\p{L}\d]{1,3}\s*$/u.test(text);
  const referenceLike = isCommercialReferenceLike(text);
  const externalWho = /^(?:[¿\s]*)quien(?:es)?\s/i.test(normalize(text)) && !requested.category && !requested.family;
  const contextualKind = !externalWho && (catalogIntent(requested.kind) || requested.kind === 'general');
  const continuation = !independent && !reset && contextualKind && (referenceLike || (shortReply && question && answersQuestion));
  const focusRefs = continuation ? recentRefs : [];
  const result = { pendingQuestion: independent || !shortReply ? null : question, recentRecommendations: reset || !contextualKind ? [] : recommendations, focusRefs };
  if (!intent) return result;

  const inherits = !independent && !reset && contextualKind && (continuation || Boolean(requested.category || requested.family));
  const filters = {
    ...requested,
    category: requested.category || (inherits || (requested.family && contextualKind) ? priorCategory : null),
    family: requested.family || (inherits ? priorFamily : null),
    size: requested.size || (inherits ? saved?.size : null) || null,
    color: requested.color || (inherits && !requested.excludedColor ? saved?.color : null) || null,
    excludedColor: requested.excludedColor || (inherits && !requested.color ? saved?.excludedColor : null) || null,
    priceMax: requested.priceMax ?? (inherits ? saved?.priceMax : null) ?? null,
    preferences: { ...(inherits ? saved?.preferences : {}), ...requested.preferences },
  };
  return { ...result, filters, collectionSince: reset ? now : saved?.collectionSince || 0, focusAnchorTurnId: continuation ? anchor?.turnId || null : null, reset };
}

export function filterFocusedProducts(products, focusRefs) {
  if (!focusRefs?.length) return products;
  const allowed = new Set(focusRefs.map((ref) => String(ref.id)));
  return products.filter((product) => allowed.has(String(product.id)));
}
