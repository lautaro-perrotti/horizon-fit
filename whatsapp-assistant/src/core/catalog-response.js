import { catalogColor, catalogSize, normalizeCommercial } from './commercial-intent.js';
import { evidenceFromTool } from './evidence.js';

const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 });
const productLabel = { short: 'shorts', calza: 'calzas', top: 'tops', campera: 'camperas', falda: 'faldas', remera: 'remeras' };

function lengthForSize(product, size) {
  if (!size || !Array.isArray(product.sizeTable?.headers) || !Array.isArray(product.sizeTable?.rows)) return null;
  if (!/\bcm\b/.test(normalizeCommercial(product.sizeTable.headers[0]))) return null;
  const column = product.sizeTable.headers.findIndex((header) => catalogSize(header) === size);
  const row = product.sizeTable.rows.find((entry) => Array.isArray(entry) && normalizeCommercial(entry[0]) === 'largo total');
  const raw = String(row?.[column] ?? '');
  const value = Number(raw.replace(',', '.'));
  return column > 0 && /^\d{1,3}(?:[.,]\d{1,2})?$/.test(raw) && value > 0 ? value : null;
}

const traitLabels = {
  fit: 'el calce', compression: 'la compresión', elasticity: 'la elasticidad', breathability: 'la transpirabilidad',
  opacity: 'la opacidad', weight: 'qué tan liviana es la prenda', coverage: 'la cobertura', comfort: 'cómo te va a resultar el calce',
};

export function composeCatalogResponse({ products, incomplete = false, ambiguousCategories = [], filters, tenantId, canLink }) {
  const empty = (reply) => ({ reply, productRefs: [], evidence: [] });
  if (!products.length) {
    if (ambiguousCategories.length) {
      const options = new Intl.ListFormat('es-AR', { type: 'disjunction' }).format(ambiguousCategories.map((type) => productLabel[type] || type));
      return empty('Esa línea tiene más de un tipo de prenda. ¿Buscás ' + options + '?');
    }
    const size = filters.size ? ' en talle ' + filters.size : '';
    const color = filters.color ? ' en color ' + filters.color : '';
    if (filters.preferences.opacity) return empty('No tengo una prueba de opacidad de esas prendas. Si querés, puedo buscar fichas por modelo y talle para que revises los detalles.');
    const criterion = size + color;
    const item = productLabel[filters.category] || 'opciones';
    if (criterion || filters.family || filters.category || incomplete) {
      return empty('No pude confirmar ' + item + criterion + ' con esos criterios. ¿Querés que busque otro modelo manteniendo ese talle y color?');
    }
    return empty('¿Qué prenda querés ver? Si ya tenés un talle o color en mente, decime y lo busco.');
  }
  const safe = products.filter((product) => canLink(product.url));
  if (!safe.length) return empty('No pude confirmar las fichas de esas opciones. ¿Querés que acote la búsqueda por modelo o color?');
  const evidence = evidenceFromTool({ tenantId, tool: 'search_products', result: { products: safe } });
  const productRefs = [];
  const lines = safe.map((product) => {
    const variant = product.selectedVariant;
    const size = filters.size || (filters.kind === 'price' && variant ? catalogSize(variant.size) : null);
    const offeredSize = size && variant ? size : null;
    const color = catalogColor(variant?.color) || (product.colors.length === 1 ? catalogColor(product.colors[0]) : null);
    const name = String(product.name || '').replace(/\s+/g, ' ').trim();
    const variantPrice = variant ? variant.price : product.price;
    const price = product.currency === 'ARS' && Number.isFinite(variantPrice) ? variantPrice : null;
    const amount = (filters.kind === 'price' || filters.comparesPrice || filters.priceMax !== null) && price !== null
      ? ' · ' + money.format(price) : '';
    const length = filters.comparesLength ? lengthForSize(product, filters.size) : null;
    productRefs.push({
      id: product.id, name, url: product.url, category: product.garmentType, family: product.family,
      ...(variant ? { variantId: variant.id, size: offeredSize, sizeLinkEligible: product.sizeLinkEligible === true } : {}),
    });
    return {
      length, name, color, price,
      text: name + (offeredSize ? ' · talle ' + offeredSize : '') + (color ? ' · ' + color : '') + amount
        + (length === null ? '' : ' · largo total publicado: ' + length + ' cm') + '\n' + product.url,
    };
  });
  let intro = filters.size ? 'Encontré estas opciones en talle ' + filters.size + ' 😊' : 'Te paso estas fichas de la tienda 😊';
  if (filters.kind === 'compare') {
    const colors = new Set(lines.map((line) => line.color).filter(Boolean));
    const sameFamily = safe.every((p) => p.family && p.family === safe[0].family && p.garmentType === safe[0].garmentType);
    const lengths = lines.filter((line) => line.length !== null);
    if (lines.length === 1) intro = 'Sólo pude confirmar esta opción con los filtros actuales.';
    else if (filters.comparesLength && lengths.length === lines.length) {
      const selectLength = filters.prefersShorter ? Math.min : Math.max;
      const chosenLength = selectLength(...lengths.map((line) => line.length));
      const top = lengths.filter((line) => line.length === chosenLength);
      intro = top.length === lengths.length ? 'La tabla publica el mismo largo total para estas opciones.' : 'Por largo total publicado, la opción más ' + (filters.prefersShorter ? 'corta' : 'larga') + ' es ' + top.map((line) => line.name).join(' y ') + '.';
    } else if (filters.comparesLength) intro = 'No tengo largos publicados comparables para ese talle. Te paso las fichas para que las veas.';
    else if (filters.comparesPrice && lines.every((line) => line.price !== null)) {
      const selectPrice = filters.prefersExpensive ? Math.max : Math.min;
      const price = selectPrice(...lines.map((line) => line.price));
      const matches = lines.filter((line) => line.price === price);
      intro = matches.length === lines.length ? 'Las opciones tienen el mismo precio publicado.' : 'Por precio publicado, ' + matches.map((line) => line.name).join(' y ') + (matches.length === 1 ? ' queda ' : ' quedan ') + (filters.prefersExpensive ? 'por encima de las demás.' : 'por debajo de las demás.');
    } else if (filters.comparesPrice) intro = 'No tengo precios verificados para comparar todas esas opciones.';
    else if (sameFamily && colors.size > 1) intro = 'Son de la misma línea y los colores son distintos. Con los datos disponibles no hay una diferencia comprobada de calce para elegir una sobre las otras.';
    else intro = 'Estas son las opciones que veníamos viendo. Para elegir una, ¿qué priorizás: el color, el precio o el largo?';
  }
  const unknown = Object.keys(filters.preferences).filter((key) => traitLabels[key]).map((key) => traitLabels[key]);
  const caveat = unknown.length ? '\n\nTe puedo mostrar las fichas; no tengo confirmado ' + unknown.join(', ') + ' para compararlas por ese criterio.' : '';
  return { reply: intro + '\n\n' + lines.map((line) => line.text).join('\n\n') + caveat, productRefs, evidence };
}
