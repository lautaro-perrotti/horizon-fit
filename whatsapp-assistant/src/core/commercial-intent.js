export const normalizeCommercial = (value = '') => String(value ?? '').toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

const categories = /\b(shorts?|bikers?|calzas?|leggings?|mallas?|tops?|sujetadores?\s+deportivos?|camperas?|chaquetas?|faldas?|polleras?|remeras?|pantalones?\s+cortos?)\b/;
const aliases = { biker: 'short', legging: 'calza', malla: 'calza', chaqueta: 'campera', pollera: 'falda', 'pantalon corto': 'short', 'pantalones cortos': 'short', 'sujetador deportivo': 'top', 'sujetadores deportivos': 'top' };
const families = /\b(dynamic|heaven|vanguard|zenith|destiny)\b/;
const colorTerms = {
  negro: /\b(negr[oa]s?|black)\b/,
  blanco: /\b(blanc[oa]s?|white)\b/,
  celeste: /\b(celestes?|sky blue|azul claro)\b/,
  azul: /\b(azul(?:es)?|blue)\b/,
  verde: /\b(verdes?|green)\b/,
  rojo: /\b(roj[oa]s?|red)\b/,
  rosa: /\b(rosas?|pink)\b/,
  bordo: /\b(bordo|bordeaux|wine|burgundy)\b/,
};
const size = 'x{0,3}[sl]|m|[2-5]xl|u|unico';
const sizeMention = new RegExp('\\b(?:talles?|size)(?:\\s*[:=]\\s*|\\s+)(' + size + '|[0-9]{1,3})\\b|\\ben\\s+(' + size + ')\\b');
const sizeOnly = new RegExp('^[\\s¿?!.]*(' + size + ')[\\s?!.,]*$');
const comparison = /\b(?:cual(?:es)?\s+(?:(?:de\s+(?:estos|esos|las|los)|es|son|me|te|se)\s+)*(?:el\s+|la\s+)?(?:mejor|recomendas?|conviene|mas|sirve|tiene)|(?:que|cual(?:es)?)\s+(?:es\s+la\s+)?diferencia(?:s)?|compara(?:r|los|las)?)\b/;
const relative = /\b(?:ese|esa|eso|este|esta|aquel|aquella|anterior|otro|otra|mismo|misma|parecid[oa]|lo tenes|la tenes)\b/;
const preferences = {
  fit: /\b(ajustad[oa]s?|cenid[oa]s?|apretadit[oa]s?|pegad[oa]s?|al cuerpo|holgad[oa]s?|suelt[oa]s?|ampli[oa]s?)\b/,
  comfort: /\bcomodo\b|\bcomoda\b/,
  weight: /\blivian[oa]s?\b/,
  coverage: /\b(?:cobertura|cubra mas)\b/,
  compression: /\b(?:compresion|compresiv[oa])\b/,
  elasticity: /\b(?:elasticidad|elastic[oa]s?|stretch)\b/,
  breathability: /\b(?:transpirabilidad|transpirable|respirable)\b/,
  opacity: /\b(?:opac[oa]|opacidad|no transparenta|que no transparente|no trasluzca)\b/,
  training: /\b(?:entrenar|entrenamiento|gimnasio|running|correr|yoga)\b/,
};

export function garmentCategory(value) {
  const text = normalizeCommercial(value);
  const matched = text.match(categories)?.[0];
  if (!matched) return null;
  const word = matched.replace(/(?:calzas|leggings|bikers|mallas|shorts|tops|camperas|chaquetas|faldas|polleras|remeras|pantalones)$/, (plural) => plural.slice(0, -1));
  return aliases[word] || word || null;
}

export function catalogFamily(value) {
  return normalizeCommercial(value).match(families)?.[0] || null;
}

export function catalogColor(value) {
  const text = normalizeCommercial(value).replace(/[-_]+/g, ' ');
  return Object.keys(colorTerms).find((key) => colorTerms[key].test(text)) || null;
}

export function catalogSize(value) {
  return normalizeCommercial(value).toUpperCase();
}

export const catalogIntent = (kind) => ['search', 'recommendation', 'compare', 'size', 'color', 'availability', 'price', 'features'].includes(kind);

export function parseCommercialIntent(raw) {
  const text = normalizeCommercial(raw);
  const category = garmentCategory(text);
  const family = catalogFamily(text);
  const explicitSize = text.match(sizeMention) || text.match(sizeOnly);
  const requestedSize = explicitSize?.[1] || explicitSize?.[2];
  const exclusion = text.match(/\b(?:sin|excepto|no\s+(?:sea|quiero|en))\s+([a-z]+(?:\s+(?:blue|claro))?)\b/);
  const excludedColor = catalogColor(exclusion?.[1]);
  const color = catalogColor(text.replace(exclusion?.[0] || /$^/, ''));
  const compare = comparison.test(text);
  const ordinal = text.match(/\b(primer[oa]?|segund[oa]?|tercer[oa]?)(?=\s+(?:en|con|de (?:estos|esos|la lista))\b|\s*[?!.,]*$)/)?.[1];
  const reference = relative.test(text) || Boolean(ordinal);
  const fit = text.match(preferences.fit)?.[0];
  const requested = Object.entries(preferences).filter(([, pattern]) => pattern.test(text)).map(([key]) => key);
  const parsedPrice = text.match(/\b(?:hasta|menos de|no mas de)\s*(?:ars\s*)?\$?\s*(\d{4,}|\d{1,3}(?:\.\d{3})+)(?!\d)/)?.[1];
  const priceMax = parsedPrice ? Number(parsedPrice.replace(/\./g, '')) : null;
  let kind = 'general';
  if (/\b(?:cambios?|devolucion(?:es)?|devolver|reembolso|reintegro|cambiar (?:mi|el) pedido)\b/.test(text)) kind = 'returns';
  else if (/\b(?:mi pedido|mi orden|seguimiento|pedido\s*#?\d+|orden\s*#?\d+)\b/.test(text)) kind = 'order';
  else if (/\b(?:envios?|entregas?|despacho|codigo postal)\b/.test(text) && (!category || /\b(?:costo|cuanto|plazo|calcul\w*|llega\w*|gratis)\b/.test(text))) kind = 'shipping';
  else if (/\b(?:cuotas?|medios? de pago|tarjetas?|efectivo|transferencia)\b/.test(text)) kind = 'payment';
  else if (compare) kind = 'compare';
  else if (/\b(?:precio|cuanto (?:sale|cuesta|vale)|cuesta|vale)\b/.test(text) || priceMax !== null) kind = 'price';
  else if (/\b(?:stock|disponib\w*|agotad\w*)\b/.test(text)) kind = 'availability';
  else if (category || family) kind = /\b(?:recomen\w*|sugeri\w*)\b/.test(text) ? 'recommendation' : 'search';
  else if (requestedSize || /\btalles?\b/.test(text)) kind = 'size';
  else if (color || excludedColor || /\bcolores?\b/.test(text)) kind = 'color';
  else if (requested.length) kind = 'features';
  else if (reference || /\b(?:links?|enlaces?)\b/.test(text) || /\b(?:recomen\w*|sugeri\w*|mejor)\b/.test(text) || /^¿?de que (?:estamos hablando|venimos hablando)\b/.test(text)) kind = 'recommendation';
  const wantsRelated = /\b(?:parecid[oa]|otro color|otra tonalidad|mismo modelo)\b/.test(text);
  return {
    kind, category, family, size: requestedSize ? catalogSize(requestedSize) : null, color, excludedColor, priceMax,
    preferences: Object.fromEntries(requested.map(key => [key, key === 'fit' ? (/^(?:holg|suelt|ampli)/.test(fit) ? 'loose' : 'tight') : true])),
    reference, ordinal: ordinal ? (ordinal.startsWith('primer') ? 0 : ordinal.startsWith('segund') ? 1 : 2) : null,
    wantsRelated, relative: compare || reference || wantsRelated || kind === 'size' || kind === 'color' || (!category && !family && ['availability', 'price', 'features', 'recommendation'].includes(kind)),
    comparesLength: /\b(?:largo|larga|longitud|cort[oa])\b/.test(text),
    prefersShorter: /\b(?:mas cort[oa]|menos larg[oa])\b/.test(text),
    comparesPrice: compare && /\b(?:precio|barat[oa]|car[oa]|economic[oa])\b/.test(text),
    prefersExpensive: /\b(?:mas car[oa]|mayor precio)\b/.test(text),
  };
}
