import { config } from '../config.js';
import { currentEvidence } from './evidence.js';

const normalize = (value) => String(value).toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const fallback = 'No pude confirmar ese dato ahora mismo. Si me decís qué producto o consulta tenés, lo reviso de nuevo';
const policyClaims = [
  { claim: /\bmercado pago\b/i, source: /\bmercado pago\b/i },
  { claim: /\bpayway\b/i, source: /\bpayway\b/i },
  { claim: /\btransferencia\b/i, source: /\btransferenc\w*/i },
  { claim: /\bcuotas? sin interes\b/i, source: /\bcuotas?\b.{0,40}\bsin interes\b|\bsin interes\b.{0,40}\bcuotas?\b/i },
  { claim: /\benvios? a todo el pais\b/i, source: /\benvi\w*\b.{0,50}(?:\btodo el pais\b|\bargentina\b)/i },
  { claim: /\bcambios? dentro de\b/i, source: /\bcambios?\b.{0,50}\bdentro de\b/i },
  { claim: /\bdevoluciones? dentro de\b/i, source: /\bdevoluciones?\b.{0,50}\bdentro de\b/i },
];
const negatesPolicy = (prefix) => /\bno\s+(?:aceptamos|ofrecemos|hacemos|enviamos|tenemos|admitimos|permitimos)\b.{0,40}$/.test(prefix);
const precedingClause = (text, at) => text.slice(Math.max(text.lastIndexOf('.', at), text.lastIndexOf(',', at), text.lastIndexOf(';', at), text.lastIndexOf('\n', at)) + 1, at);

function policySupportsClaim(facts, rule, claimText) {
  const claimed = claimText.match(rule.claim);
  if (!claimed) return true;
  const claimBefore = precedingClause(claimText, claimed.index);
  const claimNegative = negatesPolicy(claimBefore);
  return facts.some((fact) => {
    if (fact.field !== 'policy') return false;
    const content = normalize(fact.value);
    const match = content.match(rule.source);
    if (!match) return false;
    const before = precedingClause(content, match.index);
    return negatesPolicy(before) === claimNegative;
  });
}

function parsedAmounts(value) {
  const raw = String(value);
  const alternatives = [raw.replace(/\./g, '').replace(',', '.'), raw.replace(/,/g, '')];
  return [...new Set(alternatives.map(Number).filter(Number.isFinite))];
}

const orderStatusLanguage = {
  processing: /\b(?:preparaci[oó]n|preparad[oa]|preparando|procesando|en proceso)\b/i,
  pending: /\bpendiente\b/i,
  'on-hold': /\b(?:en espera|retenid[oa])\b/i,
  completed: /\b(?:completad[oa]|finalizad[oa])\b/i,
  cancelled: /\bcancelad[oa]\b/i,
  refunded: /\breembolsad[oa]\b/i,
  failed: /\b(?:fallid[oa]|rechazad[oa])\b/i,
};

function supportsOrderStatus(reply, facts) {
  const orderFacts = facts.filter((fact) => fact.field === 'order_status');
  const referencedOrder = reply.match(/\b(?:pedido|orden)\s*#?(\d{3,10})\b/i)?.[1];
  if (referencedOrder && !orderFacts.some((fact) => fact.entity.id === referencedOrder)) return false;
  if (orderFacts.length !== 1) return false;
  if (/\b(?:llega|lleg[oó]|sali[oó]|despachad[oa]|en camino|ma[nñ]ana|hoy)\b/i.test(reply)) return false;
  return Boolean(orderStatusLanguage[String(orderFacts[0].value)]?.test(reply));
}

export function validateDraftResponse({ reply, evidence = [], tenantId = config.tenantId }) {
  const reasons = [];
  if (typeof reply !== 'string' || !reply.trim()) reasons.push('empty');
  if (typeof reply !== 'string' || Buffer.byteLength(reply, 'utf8') > 4_096) reasons.push('channel_length');
  if (typeof reply !== 'string') return { ok: false, reasons, fallback };
  const secrets = [config.meta.accessToken, config.meta.appSecret, config.openaiApiKey, config.wooCommerce.consumerKey, config.wooCommerce.consumerSecret, config.adminToken].filter((value) => value?.length >= 12);
  if (secrets.some((secret) => reply.includes(secret))) reasons.push('secret');
  const facts = currentEvidence(evidence, tenantId);
  const urls = [...reply.matchAll(/https?:\/\/[^\s<>]+/gi)].map((match) => match[0].replace(/[.,;!?]+$/, ''));
  const approvedUrls = new Set(facts.flatMap((fact) => [fact.field === 'url' ? fact.value : null, fact.url]).filter(Boolean));
  if (urls.some((url) => !approvedUrls.has(url))) reasons.push('unverified_url');
  const claimText = reply.replace(/https?:\/\/[^\s<>]+/gi, '');
  const amounts = [...claimText.matchAll(/(?:\$\s*|ARS\s*)(\d[\d.,]*)|(\d[\d.,]*)\s*pesos\b|\b(?:vale|sale|cuesta|precio(?:\s+de)?)\s+(\d{4,}|\d{1,3}(?:[.,]\d{3})+(?:,\d{2})?)/gi)];
  for (const amount of amounts) {
    const numericValues = parsedAmounts(amount[1] || amount[2] || amount[3]);
    const priceFacts = facts.filter((fact) => fact.field === 'price');
    const lineStart = claimText.lastIndexOf('\n', amount.index) + 1;
    const lineEnd = claimText.indexOf('\n', amount.index);
    const line = normalize(claimText.slice(lineStart, lineEnd < 0 ? undefined : lineEnd));
    const mentions = priceFacts.flatMap((fact) => {
      const name = normalize(fact.entity.name);
      const index = line.indexOf(name);
      return index < 0 ? [] : [{ fact, position: index }];
    });
    const relativePrice = amount.index - lineStart;
    const preceding = mentions.filter((item) => item.position <= relativePrice).sort((a, b) => b.position - a.position);
    const following = mentions.filter((item) => item.position > relativePrice).sort((a, b) => a.position - b.position);
    const indirectReference = /^\s*(?:(?:el|la)\s+)?(?:primer[oa]|segund[oa]|este|esta|ese|esa)\b|^\s*(?:sale|cuesta|vale|esta a|precio|\$|ars\b)/i.test(line);
    const singleProduct = indirectReference && new Set(priceFacts.map((fact) => fact.entity.id)).size === 1 ? priceFacts[0] : null;
    const nearest = (preceding[0] || following[0])?.fact || singleProduct;
    const segment = normalize(claimText.slice(Math.max(lineStart, amount.index - 80), Math.min(lineEnd < 0 ? claimText.length : lineEnd, amount.index + amount[0].length + 40)));
    const sameProduct = priceFacts.filter((fact) => nearest && fact.entity.id === nearest.entity.id);
    const segmentWords = segment.split(/[^a-z0-9]+/);
    const matchedVariants = sameProduct.filter((fact) => fact.entity.variantId && ((fact.entity.size && segmentWords.includes(normalize(fact.entity.size))) || (fact.entity.color && segment.includes(normalize(fact.entity.color)))));
    const candidates = matchedVariants.length ? matchedVariants : sameProduct.filter((fact) => !fact.entity.variantId);
    if (!nearest || candidates.length !== 1 || candidates[0].currency !== 'ARS' || !numericValues.includes(Number(candidates[0].value))) reasons.push('unverified_price_entity');
  }
  const normalizedClaim = normalize(claimText);
  if (policyClaims.some((rule) => !policySupportsClaim(facts, rule, normalizedClaim))) reasons.push('unverified_policy');
  if (/\b(?:hay|quedan?|tenemos|disponibles?)\s+\d+\s+(?:unidades|pares|articulos|productos)\b|\b\d+\s+(?:unidades|pares)\s+(?:disponibles|en stock)\b/i.test(normalizedClaim)) reasons.push('unverified_stock_quantity');
  for (const line of claimText.split('\n')) {
    const stockClaim = /\b(?:hay|tenemos|disponible|disponibilidad|queda|quedan)\b[^.!?\n]{0,55}\b(?:talle|stock)\b|\b(?:talle|stock)\b[^.!?\n]{0,55}\b(?:hay|tenemos|disponible|queda|quedan)\b|\b(?:en stock|con stock|sin stock|figuran? disponibles?)\b/i.test(line);
    if (!stockClaim) continue;
    const size = line.match(/\btalle\s+([\p{L}\d]{1,4})/iu)?.[1];
    const negative = /\b(?:no hay|no tenemos|sin stock|agotad[oa]|no disponible)\b/i.test(line);
    const productIds = [...new Set(facts.filter((fact) => fact.entity.type === 'product' && normalize(line).includes(normalize(fact.entity.name))).map((fact) => fact.entity.id))];
    const candidates = productIds.length ? productIds : [...new Set(facts.filter((fact) => fact.entity.type === 'product').map((fact) => fact.entity.id))];
    if (!candidates.length || candidates.some((id) => !facts.some((fact) => fact.entity.id === id && fact.field === (size ? 'stock' : 'stock_general') && fact.value === !negative && (!size || normalize(fact.entity.size || '') === normalize(size))))) reasons.push('unverified_stock');
  }
  if (/\b(?:tu|el) pedido\b[^.!?\n]{0,70}\b(?:está|fue|salió|llega|llegó)(?![\p{L}])/iu.test(reply) && !supportsOrderStatus(reply, facts)) reasons.push('unverified_order_status');
  if (/\b(?:te aviso|te voy a avisar|te escribo cuando|te lo reservo|ya lo reservé)\b/i.test(reply)) reasons.push('unexecuted_action');
  return { ok: reasons.length === 0, reasons: [...new Set(reasons)], fallback };
}

export function composeEvidenceFallback({ evidence = [], tenantId = config.tenantId }) {
  const facts = currentEvidence(evidence, tenantId);
  const products = [...new Map(facts.filter((fact) => fact.entity.type === 'product' && fact.field === 'url').map((fact) => [fact.entity.id, fact])).values()].slice(0, 3);
  if (!products.length) return { reply: fallback, productRefs: [] };
  const productRefs = [];
  const lines = products.map((fact) => {
    const name = String(fact.entity.name || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    const price = facts.find((item) => item.entity.id === fact.entity.id && !item.entity.variantId && item.field === 'price' && item.currency === 'ARS' && Number.isFinite(Number(item.value)));
    productRefs.push({ id: fact.entity.id, name, url: fact.value });
    return `${name}${price ? ` (${new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(price.value)})` : ''}: ${fact.value}`;
  });
  const reply = `Encontré estas opciones en la tienda:\n${lines.join('\n')}`;
  return validateDraftResponse({ reply, evidence, tenantId }).ok ? { reply, productRefs } : { reply: fallback, productRefs: [] };
}
