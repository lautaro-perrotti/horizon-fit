import { config } from '../config.js';
import { calculateTransferPrice } from '../core/commercial-config.js';
import { catalogColor, catalogFamily, catalogSize, garmentCategory, normalizeCommercial, parseCommercialIntent } from '../core/commercial-intent.js';
import fs from 'node:fs';
import path from 'node:path';

const normalize = (value = '') => String(value).toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const tokens = (value) => normalize(value).split(/[^a-z0-9]+/).filter((token) => token.length > 2);
const searchTerms = (query) => tokens(query).filter((word) => !['ropa', 'deportiva', 'quiero', 'busco', 'tienen', 'tiene', 'producto', 'productos', 'catalogo', 'hola', 'buenas', 'disponible', 'disponibles', 'que', 'cuales', 'para', 'con', 'hay', 'una', 'unos', 'algun', 'alguna', 'me', 'mostras', 'mostrarias', 'venden', 'ofrecen', 'muestren', 'mostrar', 'estoy', 'buscando', 'talle', 'talles', 'necesito', 'recomendas', 'recomendarias', 'recomendar', 'cuanto', 'cuesta', 'sale', 'precio', 'valor', 'segundo', 'segunda', 'primero', 'primera', 'pasame', 'enlace', 'link', 'algo', 'lindo', 'linda', 'bonito', 'bonita', 'entrenar', 'entrenamiento', 'gimnasio', 'gym', 'running', 'correr', 'actividad', 'opciones', 'opcion', 'apretadito', 'apretadita', 'ajustado', 'ajustada', 'cenido', 'cenida', 'pegado', 'pegada', 'holgado', 'holgada', 'suelto', 'suelta', 'amplio', 'amplia', 'comodo', 'comoda', 'liviano', 'liviana', 'cobertura', 'compresion', 'compresivo', 'elastico', 'elasticidad', 'stretch', 'transpirable', 'transpirabilidad', 'respirable', 'opaco', 'opaca', 'opacidad', 'transparenta', 'trasluzca'].includes(word)).map((word) => word.endsWith('s') && word.length >= 4 ? word.slice(0, -1) : word);
const colorAliases = { negra: 'negro black', negro: 'negro black', blanca: 'blanco white', blanco: 'blanco white', roja: 'rojo red', rojo: 'rojo red', azul: 'blue azul', verde: 'green verde', rosa: 'pink rosa', bordo: 'bordo burgundy' };
function relevance(product, terms) {
  const haystack = normalize(`${product.name} ${product.category} ${product.colors.join(' ')} ${product.description}`);
  const words = tokens(haystack);
  return terms.reduce((total, term) => total + (normalize(colorAliases[term] || term).split(' ').some((word) => words.some((candidate) => candidate === word || (word.length >= 5 && candidate.length === word.length && [...word].filter((char, index) => char !== candidate[index]).length === 1))) ? 1 : 0), 0);
}
function matchesEveryTerm(product, terms) {
  return terms.every((term) => relevance(product, [term]) > 0);
}
const publicStore = path.resolve(config.root, '../build/horizon-fit/store.public.json');
const localCatalog = path.resolve(config.root, '../backend/wordpress/wp-content/uploads/horizon-fit-cache/featured-products.json');

function storeOrigins() {
  const manifest = fs.existsSync(publicStore) ? JSON.parse(fs.readFileSync(publicStore, 'utf8')) : {};
  return {
    api: (config.wooCommerce.storeUrl || manifest.apiOrigin || '').replace(/\/$/, ''),
    storefront: (config.wooCommerce.publicStoreUrl || manifest.canonicalOrigin || manifest.storefrontOrigin || config.wooCommerce.storeUrl || '').replace(/\/$/, ''),
    productPath: config.wooCommerce.publicProductPath || manifest.productPath || '/producto/',
  };
}

function publicProductUrl(slug, origins) {
  const basePath = String(origins.productPath || '/producto/').replace(/^\/+|\/+$/g, '');
  return `${origins.storefront}/${basePath}/${encodeURIComponent(slug)}/`;
}

export function normalizePublicProductUrl(value, origins = storeOrigins()) {
  if (!value || !origins.storefront) return value || '';
  try {
    const url = new URL(value);
    const api = origins.api ? new URL(origins.api) : null;
    const storefront = new URL(origins.storefront);
    if (!api || url.origin !== api.origin || !/^\/product(?:\/|$)/i.test(url.pathname)) return value;
    url.protocol = storefront.protocol;
    url.host = storefront.host;
    const basePath = String(origins.productPath || '/producto/').replace(/^\/+|\/+$/g, '');
    const slugPath = url.pathname.replace(/^\/product\/?/i, '').replace(/^\/+/, '');
    url.pathname = `/${basePath}/${slugPath}`;
    return url.toString();
  } catch {
    return value;
  }
}

export function mapStoreProduct(product, storefront) {
  const price = product.prices?.price;
  const minor = Number(product.prices?.currency_minor_unit ?? 2);
  const normalizedPrice = price === undefined || price === null || price === '' ? null : Number(price) / 10 ** minor;
  return {
    id: String(product.id), name: product.name, slug: product.slug, sku: product.sku || null, type: product.type || null,
    category: product.categories?.map((item) => item.name).join(', ') || 'General',
    price: normalizedPrice,
    transferPrice: calculateTransferPrice(normalizedPrice),
    currency: product.prices?.currency_code || 'ARS',
    stockStatus: product.is_in_stock ? 'instock' : 'outofstock',
    sizes: product.attributes?.filter((item) => /talle|size/i.test(item.name)).flatMap((item) => item.terms?.map((term) => term.name) || []) || [],
    colors: product.attributes?.filter((item) => /colou?r/i.test(item.name)).flatMap((item) => item.terms?.map((term) => term.name) || []) || [],
    description: String(product.short_description || (copyConflicts.has(Number(product.id)) ? '' : product.description) || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
    images: (product.images || []).map((image) => typeof image === 'string' ? image : image.src || image.url).filter(Boolean),
    imageObjects: (product.images || []).map((image) => typeof image === 'object' ? { id: image.id || null, url: image.src || image.url || null, alt: image.alt || product.name } : { id: null, url: image, alt: product.name }).filter((image) => image.url),
    sizeTable: product.sizeTable || product.size_table || null,
    url: publicProductUrl(product.slug, { storefront, productPath: config.wooCommerce.publicProductPath }), source: 'woocommerce_store_api',
  };
}

export function mapStoreVariation(variation) {
  const attributes = Object.fromEntries(String(variation.variation || '').split(',').map((part) => part.split(':').map((value) => value.trim())).filter((part) => part.length === 2).map(([key, value]) => [normalizeCommercial(key).replace(/^pa_/, ''), value]));
  const rawPrice = variation.prices?.price;
  const minor = Number(variation.prices?.currency_minor_unit ?? 2);
  return { id: String(variation.id), ...(variation.parent ? { parentId: String(variation.parent) } : {}), size: attributes.talle || attributes.size || null, color: attributes.color || attributes.colour || null, isInStock: variation.is_in_stock === true, isPurchasable: variation.is_purchasable === true, price: rawPrice === undefined || rawPrice === null || rawPrice === '' ? null : Number(rawPrice) / 10 ** minor };
}

async function storeVariations(api, productId, timeoutMs = 4_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = new URL(`${api}/wp-json/wc/store/v1/products`);
    url.searchParams.set('type', 'variation');
    url.searchParams.set('parent', String(productId));
    url.searchParams.set('per_page', '100');
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    const data = await response.json();
    return Array.isArray(data) ? data.filter((item) => Number(item.parent) === Number(productId) && /^[1-9]\d*$/.test(String(item.id ?? ''))).map(mapStoreVariation) : null;
  } catch { return null; }
  finally { clearTimeout(timer); }
}

// Scoped exceptions documented in the 2026-12-11 catalog audit. A conflicting
// unaudited parent is not guessed into a structured category.
const taxonomyCorrections = new Map([[552, 'falda'], [560, 'falda'], [568, 'falda']]);
const copyConflicts = new Set([536, 544, 548]);
const nonPublicAuditedParents = new Set([506]);
const skuTypes = { SHO: 'short', CAL: 'calza', TOP: 'top', CAM: 'campera', FAL: 'falda' };

export function catalogParentCategory(parent) {
  const nameType = garmentCategory(parent.name);
  const slugType = garmentCategory(String(parent.slug || '').replaceAll('-', ' '));
  const skuType = skuTypes[String(parent.sku || '').split('-')[1]];
  const categoryTypes = new Set((parent.categories || []).map((x) => garmentCategory(x.slug || x.name)).filter(Boolean));
  const identityTypes = new Set([nameType, slugType, skuType].filter(Boolean));
  if (identityTypes.size !== 1) return null;
  const type = nameType || slugType || skuType;
  if (taxonomyCorrections.get(Number(parent.id)) === type) return type;
  return !categoryTypes.size || categoryTypes.size === 1 && categoryTypes.has(type) ? type : null;
}

export function isVerifiedStorefrontProductUrl(value) {
  try {
    const { storefront, productPath } = storeOrigins();
    const parsed = new URL(value);
    const prefix = '/' + String(productPath).replace(/^\/+|\/+$/g, '') + '/';
    const slug = parsed.pathname.slice(prefix.length).replace(/\/$/, '');
    return parsed.origin === new URL(storefront).origin && ['http:', 'https:'].includes(parsed.protocol)
      && parsed.pathname.startsWith(prefix) && /^[a-z0-9][a-z0-9%-]*$/i.test(slug)
      && !parsed.username && !parsed.password && !parsed.search && !parsed.hash;
  } catch {
    return false;
  }
}

function matchVariation(product, variation, intent) {
  if (!variation || variation.parentId !== product.id || !variation.isInStock || !variation.isPurchasable) return false;
  if (intent.size && catalogSize(variation.size) !== intent.size) return false;
  const color = catalogColor(variation.color);
  if (intent.color && color !== intent.color) return false;
  if (intent.excludedColor && (!color || color === intent.excludedColor)) return false;
  return intent.priceMax == null || product.currency === 'ARS' && Number.isFinite(variation.price) && variation.price <= intent.priceMax;
}

export async function searchCommercialProducts(intent, { references = [], limit = 4 } = {}) {
  const { api, storefront } = storeOrigins();
  if (!api) return { products: [], incomplete: true };
  const deadline = Date.now() + 8_000;
  const ids = references.map((ref) => String(ref.id)).filter((id) => /^[1-9]\d*$/.test(id)).slice(0, 4);
  if (references.length && !ids.length) return { products: [], incomplete: true };
  const url = new URL(api + '/wp-json/wc/store/v1/products');
  url.searchParams.set('per_page', ids.length ? String(ids.length) : '100');
  if (ids.length) url.searchParams.set('include', ids.join(','));
  // The public parent endpoint supplies published visibility; never promote
  // a cache row or an orphan response from the global variations endpoint.
  const response = await fetch(url, { signal: AbortSignal.timeout(4_000) });
  if (!response.ok) throw Object.assign(new Error('WooCommerce Store API ' + response.status), { status: response.status });
  const raw = await response.json();
  if (!Array.isArray(raw)) throw new Error('Invalid catalog response');
  let cached = [];
  if (intent.comparesLength && fs.existsSync(localCatalog)) {
    try { cached = JSON.parse(fs.readFileSync(localCatalog, 'utf8')); }
    catch { /* The public catalog is still usable without cached measurements. */ }
  }
  const sizeTables = new Map(Array.isArray(cached) ? cached.filter((row) => row.sizeTable && row.slug).map((row) => [String(row.id) + ':' + row.slug, row.sizeTable]) : []);
  const candidates = raw.filter((item) => {
    if (!/^[1-9]\d*$/.test(String(item.id ?? '')) || nonPublicAuditedParents.has(Number(item.id)) || !item.slug || Number(item.parent) > 0 || item.type === 'variation' || (item.status && item.status !== 'publish') || item.is_password_protected || (ids.length && !ids.includes(String(item.id)))) return false;
    return (!intent.category || catalogParentCategory(item) === intent.category) && (!intent.family || catalogFamily(item.name) === intent.family);
  }).map((item) => ({
    ...mapStoreProduct(item, storefront), garmentType: catalogParentCategory(item), family: catalogFamily(item.name),
    sizeTable: item.sizeTable || item.size_table || sizeTables.get(String(item.id) + ':' + item.slug) || null,
    catalogStatus: 'published', parentPurchasable: item.is_purchasable === true, currency: item.prices?.currency_code || null,
  })).filter((product) => {
    const colors = product.colors.map(catalogColor);
    if (!colors.length || colors.some((color) => !color)) return true;
    return (!intent.color || colors.includes(intent.color))
      && (!intent.excludedColor || colors.some((color) => color !== intent.excludedColor));
  });
  const types = [...new Set(candidates.map((product) => product.garmentType).filter(Boolean))];
  if (!ids.length && intent.family && !intent.category && types.length > 1) {
    return { products: [], incomplete: false, ambiguousCategories: types };
  }
  if (ids.length) candidates.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  const shortlisted = candidates.slice(0, 16);
  const matches = [];
  let incomplete = candidates.length > shortlisted.length || Number(response.headers.get('x-wp-totalpages') || 1) > 1;
  for (let index = 0; index < shortlisted.length && matches.length < limit; index += 4) {
    if (Date.now() >= deadline) { incomplete = true; break; }
    const batch = shortlisted.slice(index, index + 4);
    const checked = await Promise.all(batch.map(async (product) => {
      // Check the current variant when offering a size/color/budget, rather
      // than treating a product's generic stock or price as variant evidence.
      const needsVariant = Boolean(intent.size || intent.color || intent.excludedColor || intent.priceMax != null || intent.kind === 'availability');
      if (!needsVariant) return product;
      if (!product.parentPurchasable || product.stockStatus !== 'instock') return null;
      const variants = await storeVariations(api, product.id, Math.min(4_000, Math.max(1, deadline - Date.now())));
      if (!variants) { incomplete = true; return null; }
      const eligible = variants.filter((variant) => matchVariation(product, variant, intent));
      if (!eligible.length) return null;
      if (intent.kind === 'price' || intent.priceMax !== null) eligible.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
      const selectedVariant = eligible[0];
      const sizeLinkEligible = Boolean(intent.size && variants.filter((variant) => catalogSize(variant.size) === intent.size).length === 1 && new Set(product.colors.map(catalogColor).filter(Boolean)).size <= 1);
      return { ...product, variants: eligible, selectedVariant, sizeLinkEligible };
    }));
    matches.push(...checked.filter(Boolean));
  }
  return { products: matches.slice(0, limit), incomplete };
}

export async function searchStorefrontProducts(query = '', { limit = 4, includeVariants = true } = {}) {
  const { api, storefront } = storeOrigins();
  const parsedIntent = parseCommercialIntent(query);
  const hardFilter = Boolean(parsedIntent.size || parsedIntent.color || parsedIntent.excludedColor || parsedIntent.priceMax !== null);
  const hasPreference = Object.keys(parsedIntent.preferences || {}).length > 0;
  if (api && (hardFilter || hasPreference) && (parsedIntent.category || parsedIntent.family)) {
    const structured = await searchCommercialProducts(parsedIntent, { limit });
    return includeVariants ? structured.products : structured.products.map(({ variants, selectedVariant, sizeLinkEligible, ...product }) => product);
  }
  const terms = searchTerms(query);
  const cachedMetadata = fs.existsSync(localCatalog) ? JSON.parse(fs.readFileSync(localCatalog, 'utf8')) : [];
  const enrichMetadata = (products) => products.map((product) => {
    const cached = cachedMetadata.find((item) => String(item.slug || '') === String(product.slug || '') || String(item.id || '') === String(product.id || ''));
    return cached?.sizeTable && !product.sizeTable ? { ...product, sizeTable: cached.sizeTable } : product;
  });
  if (api) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    try {
      const url = new URL(`${api}/wp-json/wc/store/v1/products`);
      url.searchParams.set('per_page', String(Math.min(100, Math.max(40, limit))));
      if (terms.length) url.searchParams.set('search', terms[0]);
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`WooCommerce Store API ${response.status}`);
      const products = await response.json();
      if (!Array.isArray(products)) throw new Error('WooCommerce Store API devolvió un formato inesperado');
      let candidates = enrichMetadata(products.map((item) => mapStoreProduct(item, storefront)));
      if (terms.length && !candidates.some((item) => matchesEveryTerm(item, terms))) {
        const allUrl = new URL(`${api}/wp-json/wc/store/v1/products`);
        allUrl.searchParams.set('per_page', '100');
        const allResponse = await fetch(allUrl, { signal: controller.signal });
        if (allResponse.ok) candidates = enrichMetadata((await allResponse.json()).map((item) => mapStoreProduct(item, storefront)));
      }
      const selected = candidates.filter((item) => matchesEveryTerm(item, terms)).sort((a, b) => relevance(b, terms) - relevance(a, terms)).slice(0, limit);
      return includeVariants ? Promise.all(selected.map(async (product) => ({ ...product, variants: await storeVariations(api, product.id) }))) : selected;
    } catch (error) {
      console.error(JSON.stringify({ event: 'store_catalog_unavailable', reason: error.name || 'error', code: error.cause?.code || null }));
    } finally { clearTimeout(timer); }
  }
  if (!fs.existsSync(localCatalog)) return [];
  const cached = JSON.parse(fs.readFileSync(localCatalog, 'utf8'));
  return cached.filter((item) => item.status === 'publish' && (!terms.length || terms.some((word) => tokens(`${item.name} ${item.description || ''}`).some((candidate) => candidate.startsWith(word))))).slice(0, limit).map((item) => ({ id: String(item.id), name: item.name, slug: item.slug, category: 'Activewear', price: null, stockStatus: 'unknown', sizes: item.sizes || [], colors: item.colors || [], description: item.shortDescription || item.description || '', images: item.images || [], imageObjects: item.imageObjects || [], sizeTable: item.sizeTable || null, url: publicProductUrl(item.slug, { storefront, productPath: config.wooCommerce.publicProductPath }), source: 'woocommerce_cached_catalog' }));
}

function configured() {
  return Boolean(config.wooCommerce.storeUrl && config.wooCommerce.consumerKey && config.wooCommerce.consumerSecret);
}

function baseUrl() {
  return `${config.wooCommerce.storeUrl.replace(/\/$/, '')}/wp-json/${config.wooCommerce.apiVersion.replace(/^\//, '')}`;
}

function authUrl(pathname, params = {}) {
  const url = new URL(`${baseUrl()}/${pathname.replace(/^\//, '')}`);
  Object.entries(params).forEach(([key, value]) => { if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value); });
  return url;
}

async function request(pathname, params = {}) {
  if (!configured()) throw new Error('WooCommerce no está configurado');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.wooCommerce.timeoutMs);
  try {
    const basic = Buffer.from(`${config.wooCommerce.consumerKey}:${config.wooCommerce.consumerSecret}`).toString('base64');
    const response = await fetch(authUrl(pathname, params), { signal: controller.signal, headers: { Accept: 'application/json', Authorization: `Basic ${basic}` } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { const error = new Error(`WooCommerce ${response.status}`); error.status = response.status; throw error; }
    return data;
  } finally { clearTimeout(timer); }
}

function mapProduct(product) {
  const origins = storeOrigins();
  const price = Number(product.price || product.regular_price || 0);
  return {
    id: String(product.id),
    name: product.name,
    slug: product.slug,
    category: product.categories?.map((category) => category.name).join(', ') || 'General',
    price,
    transferPrice: calculateTransferPrice(price),
    regularPrice: Number(product.regular_price || 0),
    salePrice: Number(product.sale_price || 0),
    currency: product.currency || 'ARS',
    stockStatus: product.stock_status || 'unknown',
    stockQuantity: product.stock_quantity ?? null,
    manageStock: Boolean(product.manage_stock),
    sizes: product.attributes?.filter((attribute) => /talle|size/i.test(attribute.name)).flatMap((attribute) => attribute.options || []) || [],
    colors: product.attributes?.filter((attribute) => /color|colour/i.test(attribute.name)).flatMap((attribute) => attribute.options || []) || [],
    description: String(product.short_description || product.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
    images: (product.images || []).map((image) => image.src).filter(Boolean),
    url: normalizePublicProductUrl(product.permalink || '', origins),
    source: 'woocommerce',
    raw: { type: product.type, variationCount: product.variations?.length || 0 },
  };
}

export async function searchWooCommerceProducts(query = '', { category, perPage = 12 } = {}) {
  const products = await request('products', { search: query, category, status: 'publish', per_page: Math.min(Math.max(Number(perPage) || 12, 1), 100), orderby: 'date', order: 'desc' });
  return products.map(mapProduct);
}

export async function getWooCommerceProduct(productId) {
  return mapProduct(await request(`products/${encodeURIComponent(productId)}`));
}

export async function getWooCommerceCategories() {
  const categories = await request('products/categories', { per_page: 100, hide_empty: true });
  return categories.map((category) => ({ id: category.id, name: category.name, slug: category.slug, count: category.count }));
}

export async function findWooCommerceOrders({ orderId, email, phone }) {
  if (!orderId || (!email && !phone)) throw new Error('Para consultar un pedido se requiere número y email o teléfono de facturación');
  const orders = await request(`orders/${encodeURIComponent(orderId)}`);
  const normalizedEmail = normalize(email);
  const normalizedPhone = normalize(phone).replace(/[^0-9]/g, '');
  const billingEmail = normalize(orders.billing?.email);
  const billingPhone = normalize(orders.billing?.phone).replace(/[^0-9]/g, '');
  if ((normalizedEmail && normalizedEmail !== billingEmail) || (normalizedPhone && (!billingPhone || normalizedPhone.length < 10 || !billingPhone.endsWith(normalizedPhone)))) return { authorized: false };
  const meta = Object.fromEntries((orders.meta_data || []).filter((item) => ['_hf_transter_external_tracking', '_hf_transter_external_courier', '_hf_transter_remote_status_text'].includes(item.key)).map((item) => [item.key, item.value]));
  return { authorized: true, order: { number: String(orders.number), status: orders.status, shippingMethods: (orders.shipping_lines || []).map((item) => item.method_title).filter(Boolean), trackingAvailable: Boolean(meta._hf_transter_external_tracking), shippingStatus: meta._hf_transter_remote_status_text || null } };
}

export function getWooCommerceDiagnostics() {
  const { api } = storeOrigins();
  return { configured: Boolean(api), catalogConfigured: Boolean(api), ordersConfigured: configured(), storeUrl: api || null, apiVersion: config.wooCommerce.apiVersion, connectionStatus: api ? 'catalog_configured_not_checked' : 'not_configured' };
}

export async function testWooCommerceConnection() {
  const { api } = storeOrigins();
  if (!api) return { ok: false, status: 'not_configured', error: 'Falta la URL de la tienda' };
  try {
    const products = await searchStorefrontProducts('', { limit: 1, includeVariants: false });
    const catalogConnected = products[0]?.source === 'woocommerce_store_api';
    return { ok: catalogConnected, status: catalogConnected ? 'catalog_connected' : 'catalog_unavailable', storeUrl: api, sampleCount: catalogConnected ? products.length : 0, ordersConfigured: configured() };
  } catch (error) { return { ok: false, status: 'error', error: error.message }; }
}

export { configured as isWooCommerceConfigured, mapProduct, request as wooCommerceRequest, storeOrigins, tokens };
