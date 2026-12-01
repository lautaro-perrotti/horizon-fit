import { config } from '../config.js';
import fs from 'node:fs';
import path from 'node:path';

const normalize = (value = '') => String(value).toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const tokens = (value) => normalize(value).split(/[^a-z0-9]+/).filter((token) => token.length > 2);
const searchTerms = (query) => tokens(query).filter((word) => !['ropa', 'deportiva', 'quiero', 'busco', 'tienen', 'tiene', 'producto', 'productos', 'catalogo', 'hola', 'buenas', 'disponible', 'disponibles', 'que', 'cuales', 'para', 'con', 'hay', 'una', 'unos', 'algun', 'alguna', 'me', 'mostras', 'mostrarias', 'venden', 'ofrecen', 'muestren', 'mostrar', 'estoy', 'buscando', 'talle', 'talles', 'necesito', 'recomendas', 'recomendarias', 'cuanto', 'cuesta', 'sale', 'precio', 'valor', 'segundo', 'segunda', 'primero', 'primera', 'pasame', 'enlace', 'link'].includes(word)).map((word) => word.endsWith('s') && word.length >= 4 ? word.slice(0, -1) : word);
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
  return { api: (config.wooCommerce.storeUrl || manifest.apiOrigin || '').replace(/\/$/, ''), storefront: (manifest.storefrontOrigin || config.wooCommerce.storeUrl || '').replace(/\/$/, '') };
}

export function mapStoreProduct(product, storefront) {
  const price = product.prices?.price;
  const minor = Number(product.prices?.currency_minor_unit ?? 2);
  return {
    id: String(product.id), name: product.name, slug: product.slug,
    category: product.categories?.map((item) => item.name).join(', ') || 'General',
    price: price === undefined || price === null || price === '' ? null : Number(price) / 10 ** minor,
    currency: product.prices?.currency_code || 'ARS',
    stockStatus: product.is_in_stock ? 'instock' : 'outofstock',
    sizes: product.attributes?.filter((item) => /talle|size/i.test(item.name)).flatMap((item) => item.terms?.map((term) => term.name) || []) || [],
    colors: product.attributes?.filter((item) => /color/i.test(item.name)).flatMap((item) => item.terms?.map((term) => term.name) || []) || [],
    description: String(product.short_description || product.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
    url: `${storefront}/product/${encodeURIComponent(product.slug)}/`, source: 'woocommerce_store_api',
  };
}

export function mapStoreVariation(variation) {
  const attributes = Object.fromEntries(String(variation.variation || '').split(',').map((part) => part.split(':').map((value) => value.trim())).filter((part) => part.length === 2));
  const rawPrice = variation.prices?.price;
  const minor = Number(variation.prices?.currency_minor_unit ?? 2);
  return { id: String(variation.id), size: attributes.Talle || attributes.Size || null, color: attributes.Color || attributes.Colour || null, isInStock: Boolean(variation.is_in_stock), isPurchasable: Boolean(variation.is_purchasable), price: rawPrice === undefined || rawPrice === null || rawPrice === '' ? null : Number(rawPrice) / 10 ** minor };
}

async function storeVariations(api, productId) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_000);
  try {
    const url = new URL(`${api}/wp-json/wc/store/v1/products`);
    url.searchParams.set('type', 'variation');
    url.searchParams.set('parent', String(productId));
    url.searchParams.set('per_page', '100');
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    const data = await response.json();
    return Array.isArray(data) ? data.filter((item) => Number(item.parent) === Number(productId)).map(mapStoreVariation) : null;
  } catch { return null; }
  finally { clearTimeout(timer); }
}

export async function searchStorefrontProducts(query = '', { limit = 4, includeVariants = true } = {}) {
  const { api, storefront } = storeOrigins();
  const terms = searchTerms(query);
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
      let candidates = products.map((item) => mapStoreProduct(item, storefront));
      if (terms.length && !candidates.some((item) => matchesEveryTerm(item, terms))) {
        const allUrl = new URL(`${api}/wp-json/wc/store/v1/products`);
        allUrl.searchParams.set('per_page', '100');
        const allResponse = await fetch(allUrl, { signal: controller.signal });
        if (allResponse.ok) candidates = (await allResponse.json()).map((item) => mapStoreProduct(item, storefront));
      }
      const selected = candidates.filter((item) => matchesEveryTerm(item, terms)).sort((a, b) => relevance(b, terms) - relevance(a, terms)).slice(0, limit);
      return includeVariants ? Promise.all(selected.map(async (product) => ({ ...product, variants: await storeVariations(api, product.id) }))) : selected;
    } catch (error) {
      console.error(JSON.stringify({ event: 'store_catalog_unavailable', reason: error.name || 'error', code: error.cause?.code || null }));
    } finally { clearTimeout(timer); }
  }
  if (!fs.existsSync(localCatalog)) return [];
  const cached = JSON.parse(fs.readFileSync(localCatalog, 'utf8'));
  return cached.filter((item) => item.status === 'publish' && (!terms.length || terms.some((word) => tokens(`${item.name} ${item.description || ''}`).some((candidate) => candidate.startsWith(word))))).slice(0, limit).map((item) => ({ id: String(item.id), name: item.name, slug: item.slug, category: 'Activewear', price: null, stockStatus: 'unknown', sizes: [], colors: [], description: item.shortDescription || '', url: `${storefront}/product/${encodeURIComponent(item.slug)}/`, source: 'woocommerce_cached_catalog' }));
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
  return {
    id: String(product.id),
    name: product.name,
    slug: product.slug,
    category: product.categories?.map((category) => category.name).join(', ') || 'General',
    price: Number(product.price || product.regular_price || 0),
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
    url: product.permalink || '',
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

export { configured as isWooCommerceConfigured, mapProduct, request as wooCommerceRequest, tokens };
