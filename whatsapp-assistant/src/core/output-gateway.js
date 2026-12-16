import { config } from '../config.js';
import { currentEvidence } from './evidence.js';
import { catalogIntent, parseCommercialIntent } from './commercial-intent.js';

const normalize = (value) => String(value).toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const fallback = 'No pude confirmar ese dato ahora mismo. Si me decís qué producto o consulta tenés, lo reviso de nuevo';
const isInternalMediaUrl = (value) => {
  try {
    const url = new URL(value);
    return /^api\./i.test(url.hostname) || /(?:^|\/)wp-content\/uploads(?:\/|$)|(?:^|\/)wp-json(?:\/|$)/i.test(url.pathname);
  } catch {
    return false;
  }
};

const normalizeSize = (value) => normalize(value ?? '').trim().toUpperCase();

function verifiedSizeLinks(facts) {
  const urls = new Map(facts.filter((fact) => fact.entity.type === 'product' && fact.field === 'url').map((fact) => [fact.entity.id, fact.value]));
  const links = [];
  for (const fact of facts) {
    if (fact.entity.type !== 'product' || fact.field !== 'stock' || fact.value !== true || !fact.entity.variantId) continue;
    const size = normalizeSize(fact.entity.size);
    const base = urls.get(fact.entity.id);
    if (!base || !/^[A-Z0-9.-]{1,16}$/.test(size) || isInternalMediaUrl(base)) continue;
    try {
      const url = new URL(base);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) continue;
      url.searchParams.set('talle', size);
      links.push({ base, size, url: url.href });
    } catch {
      // A malformed catalog URL cannot produce an approved variant link.
    }
  }
  return links;
}

export function applyVerifiedSizeLinks({ reply, productRefs, evidence, tenantId, text, size, eligibleRefsOnly = false }) {
  const requested = normalizeSize(size || parseCommercialIntent(text).size);
  if (!requested) return { reply, productRefs };
  const links = verifiedSizeLinks(currentEvidence(evidence, tenantId));
  const baseByVariant = new Map(links.map(({ base, url }) => [url, base]));
  const eligibleUrls = new Set(productRefs.filter((ref) => ref.sizeLinkEligible === true && normalizeSize(ref.size) === requested).map((ref) => ref.url));
  const sizedByBase = new Map(links.filter(({ size, base }) => size === requested && (!eligibleRefsOnly || eligibleUrls.has(base))).map(({ base, url }) => [base, url]));
  const select = (url) => {
    const base = baseByVariant.get(url) || url;
    return sizedByBase.get(base) || base;
  };
  return {
    reply: reply.replace(/https?:\/\/[^\s<>()]+/gi, (token) => {
      const url = token.replace(/[.,;!?\]]+$/, '');
      return select(url) + token.slice(url.length);
    }),
    productRefs: productRefs.map((ref) => ({ ...ref, url: select(ref.url) })),
  };
}

const policyClaims = [
  { claim: /\bmercado pago\b/i, source: /\bmercado pago\b/i },
  { claim: /\bpayway\b/i, source: /\bpayway\b/i },
  { claim: /\btransferencia\b/i, source: /\btransferenc\w*/i },
  { claim: /\b10\s*%\b.{0,45}\btransferenc\w*\b|\btransferenc\w*\b.{0,45}\b10\s*%\b/i, source: /\b10\s*%\b.{0,70}\btransferenc\w*\b|\btransferenc\w*\b.{0,70}\b10\s*%\b/i },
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

const groundingStopwords = new Set('para como desde cuando que los las una uno por con del una puede podés podes tenés tenes quiero querés queres gracias consulta información informacion tienda política politica según segun caso acá aca este esta estos estas'.split(/\s+/));
const policyDetailSyntax = /\b(?:debe|ten[eé]s\s+que|hay\s+que|dentro\s+de|desde|cuando|si\s+recib|costos?|modalidad|requisitos?|comprobante|embalaje|packaging|accesorios?|disponibilidad|instrucciones|fotos?|condiciones?)\b/i;
const negativeBusinessClaim = /\b(?:no\s+(?:contamos|tenemos|hacemos|ofrecemos|vendemos|aceptamos|realizamos)|no\s+hay)\b[^.!?\n]{0,80}\b(?:local(?:\s+f[ií]sico)?|showroom|mayorista|efectivo|env[ií]o(?:s)?\s+en\s+el\s+d[ií]a|entrega\s+en\s+el\s+d[ií]a)\b/i;

function policyDetailIsGrounded(reply, facts) {
  const policyText = normalize(facts.filter((fact) => fact.field === 'policy').map((fact) => fact.value).join(' '));
  if (!policyText) return true;
  const sourceWords = policyText.split(/[^a-z0-9]+/).filter((word) => word.length >= 4);
  const sentences = String(reply).split(/(?<=[.!?])\s+|\n+/).map((sentence) => sentence.trim()).filter(Boolean);
  for (const sentence of sentences) {
    if (!/\b(?:cambio|cambios|devoluci|prenda|pedido|compra|reintegro|reembolso)\w*\b/i.test(sentence) || !policyDetailSyntax.test(sentence)) continue;
    const words = normalize(sentence).split(/[^a-z0-9]+/).filter((word) => word.length >= 4 && !groundingStopwords.has(word));
    if (words.length < 5) continue;
    const overlap = words.filter((word) => sourceWords.some((source) => source === word || source.startsWith(word.slice(0, 5)) || word.startsWith(source.slice(0, 5)))).length;
    if (overlap / words.length < 0.45) return false;
  }
  return true;
}

export function validateDraftResponse({ reply, evidence = [], tenantId = config.tenantId, scope = 'commercial' }) {
  const reasons = [];
  if (typeof reply !== 'string' || !reply.trim()) reasons.push('empty');
  if (typeof reply !== 'string' || Buffer.byteLength(reply, 'utf8') > 4_096) reasons.push('channel_length');
  if (typeof reply !== 'string') return { ok: false, reasons, fallback };
  if (scope === 'out_of_scope' && !/(?:horizon\s*fit|tienda|productos?|talles?|stock|env[ií]os?|pedidos?|compras?)/i.test(reply)) reasons.push('out_of_scope_answer');
  const secrets = [config.meta.accessToken, config.meta.appSecret, config.openaiApiKey, config.wooCommerce.consumerKey, config.wooCommerce.consumerSecret, config.adminToken].filter((value) => value?.length >= 12);
  if (secrets.some((secret) => reply.includes(secret))) reasons.push('secret');
  const facts = currentEvidence(evidence, tenantId);
  const urls = [...reply.matchAll(/https?:\/\/[^\s<>]+/gi)].map((match) => match[0].replace(/[.,;!?]+$/, ''));
  const approvedUrls = new Set(facts.flatMap((fact) => [fact.field === 'url' || fact.field === 'image' ? fact.value : null, fact.url]).filter(Boolean));
  for (const { url } of verifiedSizeLinks(facts)) approvedUrls.add(url);
  if (urls.some(isInternalMediaUrl)) reasons.push('internal_media_url');
  if (urls.some((url) => !approvedUrls.has(url))) reasons.push('unverified_url');
  if (/\b(?:env[ií]o|entrega|plazo|costo)\b/i.test(reply) && /\boperador(?:es)?\b/i.test(reply)) reasons.push('internal_logistics_term');
  if (/\b(?:cambio|cambios|devoluci[oó]n|devolver)\b/i.test(reply) && /\b(?:etiquet\w*|packaging|embalaje|accesorios?\s+originales?|prenda\s+involucrada)\b/i.test(reply)) reasons.push('legacy_returns_wording');
  const claimText = reply.replace(/https?:\/\/[^\s<>]+/gi, '');
  const amounts = [...claimText.matchAll(/(?:\$\s*|ARS\s*)(\d[\d.,]*)|(\d[\d.,]*)\s*pesos\b|\b(?:vale|sale|cuesta|precio(?:\s+de)?)\s+(\d{4,}|\d{1,3}(?:[.,]\d{3})+(?:,\d{2})?)/gi)];
  for (const amount of amounts) {
    const numericValues = parsedAmounts(amount[1] || amount[2] || amount[3]);
    const transferContext = /\btransferenc\w*/i.test(claimText);
    const priceFacts = facts.filter((fact) => fact.field === (transferContext ? 'transfer_price' : 'price'));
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
    const indirectReference = /^\s*(?:(?:el|la)\s+)?(?:primer[oa]|segund[oa]|este|esta|ese|esa)\b|^\s*(?:sale|cuesta|vale|esta a|te queda|quedaría|precio|\$|ars\b)/i.test(line);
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
  if (!policyDetailIsGrounded(claimText, facts)) reasons.push('unverified_policy_detail');
  if (negativeBusinessClaim.test(normalizedClaim)) {
    const supported = facts.some((fact) => fact.field === 'policy' && negativeBusinessClaim.test(normalize(fact.value)));
    if (!supported) reasons.push('unverified_negative_business_fact');
  }
  const shippingContext = /\b(?:env[ií]o|entrega|retir\w*|plazo|costo|transportista|correo)\b/i.test(normalizedClaim);
  const specificShipping = shippingContext ? normalizedClaim.match(/\b(?:express|estandar|moto(?:mensajeria)?|retiro|retirar|transportista|correo|entrega\s+(?:hoy|manana)|\d+\s*(?:hs?|dias?))\b/i)?.[0] : null;
  if (specificShipping && !facts.some((fact) => fact.field === 'policy' && normalize(fact.value).includes(specificShipping))) reasons.push('unverified_shipping_option');
  if (/\b(?:hay|quedan?|tenemos|disponibles?)\s+\d+\s+(?:unidades|pares|articulos|productos)\b|\b\d+\s+(?:unidades|pares)\s+(?:disponibles|en stock)\b/i.test(normalizedClaim)) reasons.push('unverified_stock_quantity');
  for (const line of claimText.split('\n')) {
    const stockClaim = /\b(?:hay|tenemos|disponible|disponibilidad|queda|quedan)\b[^.!?\n]{0,55}\b(?:talle|stock)\b|\b(?:talle|stock)\b[^.!?\n]{0,55}\b(?:hay|tenemos|disponible|queda|quedan)\b|\b(?:en stock|con stock|sin stock|figuran? disponibles?)\b/i.test(line);
    if (!stockClaim || /\b(?:si|cuando|consult[aá]|revis[aá]|pod[eé]s)\b/i.test(line)) continue;
    const size = line.match(/\btalle\s+([\p{L}\d]{1,4})/iu)?.[1];
    const negative = /\b(?:no hay|no tenemos|sin stock|agotad[oa]|no disponible)\b/i.test(line);
    const productIds = [...new Set(facts.filter((fact) => fact.entity.type === 'product' && normalize(line).includes(normalize(fact.entity.name))).map((fact) => fact.entity.id))];
    const candidates = productIds.length ? productIds : [...new Set(facts.filter((fact) => fact.entity.type === 'product').map((fact) => fact.entity.id))];
    if (!candidates.length || candidates.some((id) => !facts.some((fact) => fact.entity.id === id && fact.field === (size ? 'stock' : 'stock_general') && fact.value === !negative && (!size || normalize(fact.entity.size || '') === normalize(size))))) reasons.push('unverified_stock');
  }
  if (/\b(?:tu|el) pedido\b[^.!?\n]{0,70}\b(?:está|fue|salió|llega|llegó)(?![\p{L}])/iu.test(reply) && !supportsOrderStatus(reply, facts)) reasons.push('unverified_order_status');
  if (/\b(?:te aviso|te voy a avisar|te escribo cuando|te lo reservo|ya lo reservé)\b/i.test(reply)) reasons.push('unexecuted_action');
  if (/\b(?:agreg(?:o|arlo|arte|amos?)\s+al\s+carrito|sum(?:o|arlo|arte|amos?)\s+al\s+carrito|te\s+lo\s+reservo|reserv(?:o|arlo|arte)|aplico\s+(?:un\s+)?descuento|confirmo\s+(?:el\s+)?pago|modifico\s+(?:la\s+)?direcci[oó]n|programo\s+(?:la\s+)?entrega|cancelo\s+(?:el\s+)?pedido|yo\s+lo\s+agrego|yo\s+lo\s+anoto|dejo\s+(?:la\s+)?indicaci[oó]n)\b/i.test(reply)) reasons.push('unavailable_action');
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
  const reply = `¡Encontré estas opciones en la tienda! 😊\n\n${lines.join('\n\n')}\n\n¿Querés que revise algún talle o color en particular?`;
  return validateDraftResponse({ reply, evidence, tenantId }).ok ? { reply, productRefs } : { reply: fallback, productRefs: [] };
}

export function composeCapabilityFallback({ reasons = [], evidence = [], tenantId = config.tenantId, intent = null }) {
  if (catalogIntent(intent) && reasons.some((reason) => ['unverified_url', 'unverified_price_entity', 'unverified_policy', 'unverified_policy_detail', 'unverified_stock'].includes(reason))) {
    // A stock rejection cannot be reconstructed from a general product link.
    const recovered = reasons.includes('unverified_stock') ? null : composeEvidenceFallback({ evidence, tenantId });
    if (recovered?.productRefs.length) return recovered;
    return {
      reply: intent === 'compare'
        ? 'No pude confirmar una diferencia entre esas opciones. ¿Qué te importa más para elegir: el color, el largo o el precio?'
        : 'No pude confirmar opciones para ese criterio en el catálogo. ¿Querés que revisemos otro color o modelo?',
      productRefs: [],
    };
  }
  if (reasons.includes('internal_media_url')) {
    const product = currentEvidence(evidence, tenantId).find((fact) => fact.entity.type === 'product' && fact.field === 'url');
    if (product?.value) return { reply: `No puedo enviar la imagen directamente por acá, pero te paso la ficha oficial de ${product.entity.name}: ${product.value}\n\nAhí podés ver las fotos y todos los detalles del producto.`, productRefs: [{ id: product.entity.id, name: product.entity.name, url: product.value }] };
    return { reply: 'No puedo enviar la imagen directamente por acá. Si me pasás el nombre del producto, te comparto su ficha oficial en la tienda.', productRefs: [] };
  }
  if (reasons.includes('internal_logistics_term')) return { reply: 'Hacemos envíos a todo el país. El plazo y el costo dependen de tu destino y de la modalidad disponible, y aparecen en el checkout antes de pagar. Si me pasás tu código postal, te oriento mejor.', productRefs: [] };
  if (reasons.includes('legacy_returns_wording')) return { reply: 'Podés solicitar una devolución dentro de los 15 días desde la recepción. Para iniciarla, escribinos con tu número de pedido y la prenda que elegiste. Si recibiste un producto distinto o con una falla, adjuntá fotos de la prenda para que podamos revisarlo. En una reposición por falla no se cobra un nuevo envío. En un cambio de talle sí se cobra el envío correspondiente.', productRefs: [] };
  if (reasons.includes('unverified_negative_business_fact')) return { reply: 'No tengo confirmado ese dato por ahora. Si querés, puedo derivar la consulta al equipo para que te lo confirme.', productRefs: [] };
  if (reasons.includes('unavailable_action')) return { reply: 'Todavía no puedo agregar productos al carrito ni modificar una compra desde este chat. Si me pasás el producto, te comparto el enlace oficial y te acompaño para finalizarla en la tienda.', productRefs: [] };
  if (reasons.includes('unexecuted_action')) return { reply: 'No quiero prometerte una acción que no puedo ejecutar desde WhatsApp. Si me pasás el producto o el pedido, reviso la información disponible y te indico el próximo paso.', productRefs: [] };
  if (reasons.includes('unverified_shipping_option')) return { reply: 'Puedo orientarte con los envíos, pero no tengo confirmada esa modalidad o ese plazo para tu destino. ¿Me pasás tu localidad o código postal y te digo qué información oficial está disponible?', productRefs: [] };
  if (reasons.includes('unverified_stock')) return { reply: 'No tengo una confirmación suficiente de disponibilidad para afirmártelo. Si me pasás el producto y el talle que buscás, lo reviso en la tienda.', productRefs: [] };
  if (intent === 'returns' && (reasons.includes('unverified_policy') || reasons.includes('unverified_policy_detail'))) {
    const policy = currentEvidence(evidence, tenantId).find((fact) => fact.field === 'policy' && /cambio|devoluci/i.test(String(fact.value)));
    return { reply: policy?.url ? `Para no inventarte condiciones, te comparto la política oficial de cambios y devoluciones: ${policy.url}\n\nSi me contás qué pasó con la compra, te ayudo a identificar qué información falta para revisarlo.` : 'Para no inventarte condiciones, necesito consultar el caso puntual con una persona del equipo. Si me contás qué pasó con la compra, te indico cómo seguir.', productRefs: [] };
  }
  return composeEvidenceFallback({ evidence, tenantId });
}
