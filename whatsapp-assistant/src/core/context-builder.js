const MAX_QUESTION_AGE_MS = 30 * 60_000;

export function buildTurnContext({ text, history = [], independent = false, now = Date.now() }) {
  const delivered = history.filter((message) => message.direction === 'inbound' || ['sent', 'delivered', 'read', 'simulated'].includes(message.status));
  const lastOutbound = [...delivered].reverse().find((message) => message.direction === 'outbound');
  const shortReply = String(text || '').trim().split(/\s+/).length <= 5;
  const recent = lastOutbound && now - new Date(lastOutbound.createdAt || 0).getTime() < MAX_QUESTION_AGE_MS;
  const question = recent ? lastOutbound.text?.match(/[^?\n]{1,180}\?\s*$/u)?.[0]?.trim() || null : null;
  const recommendations = !independent && (shortReply || /\b(?:ese|esa|primero|segundo|tercero|anterior|otro|otra)\b/i.test(text))
    ? delivered.filter((message) => message.direction === 'outbound' && message.productRefs?.length).slice(-2).map((message) => ({ turnId: message.turnId || null, refs: message.productRefs }))
    : [];
  const questionWords = String(question || '').toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((word) => word.length >= 4);
  const answerWords = String(text || '').toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const answersQuestion = answerWords.some((word) => questionWords.includes(word)) || /^\s*[\p{L}\d]{1,3}\s*$/u.test(text);
  const focusRefs = !independent && shortReply && question && answersQuestion ? recommendations.at(-1)?.refs || [] : [];
  return { pendingQuestion: independent || !shortReply ? null : question, recentRecommendations: recommendations, focusRefs };
}

export function filterFocusedProducts(products, focusRefs) {
  if (!focusRefs?.length) return products;
  const allowed = new Set(focusRefs.map((ref) => String(ref.id)));
  return products.filter((product) => allowed.has(String(product.id)));
}
