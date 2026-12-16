import crypto from 'node:crypto';
import { wooCommerceRequest, isWooCommerceConfigured } from './woocommerce.js';
import { appendAutomationEvent } from '../core/automations.js';

const now = () => new Date().toISOString();
const makeId = (prefix) => `${prefix}_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
const clone = (value) => JSON.parse(JSON.stringify(value));

export const WOO_SYNC_ENTITIES = ['products', 'categories', 'attributes', 'variations', 'customers', 'orders'];

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, stable(item)]));
  return value;
}

function hash(value) { return crypto.createHash('sha256').update(JSON.stringify(stable(value))).digest('hex'); }
function contentHash(record) { const copy = { ...record }; delete copy.observedAt; delete copy.updatedAt; return hash(copy); }

export function normalizeWooAttributeName(value = '') {
  const name = String(value).toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^pa_/, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  if (['talle', 'talles', 'size', 'sizes'].includes(name)) return 'size';
  if (['color', 'colores', 'colour', 'colours'].includes(name)) return 'color';
  return name;
}

export function extractWooAttributes(attributes = []) {
  const result = {};
  for (const attribute of Array.isArray(attributes) ? attributes : []) {
    const name = normalizeWooAttributeName(attribute.name || attribute.slug || attribute.taxonomy);
    const values = attribute.option !== undefined ? [attribute.option] : Array.isArray(attribute.options) ? attribute.options : Array.isArray(attribute.terms) ? attribute.terms.map((term) => term.name || term.slug).filter(Boolean) : [];
    if (!name || !values.length) continue;
    result[name] = [...new Set([...(result[name] || []), ...values.map((item) => String(item).trim()).filter(Boolean)])];
  }
  return result;
}

export function normalizeWooProduct(product, tenantId, source = 'woocommerce_rest') {
  const attributes = extractWooAttributes(product.attributes);
  const variants = Array.isArray(product.variations) ? product.variations.map(String) : [];
  const record = {
    id: `woo_product_${tenantId}_${product.id}`,
    tenantId,
    wooId: String(product.id),
    type: product.type || 'simple',
    name: String(product.name || '').trim(),
    slug: product.slug || null,
    sku: product.sku || null,
    status: product.status || 'publish',
    purchasable: product.purchasable !== false,
    price: product.price === '' || product.price == null ? null : Number(product.price),
    regularPrice: product.regular_price === '' || product.regular_price == null ? null : Number(product.regular_price),
    salePrice: product.sale_price === '' || product.sale_price == null ? null : Number(product.sale_price),
    stockStatus: product.stock_status || (product.in_stock === true ? 'instock' : 'unknown'),
    stockQuantity: product.stock_quantity ?? null,
    manageStock: Boolean(product.manage_stock),
    categories: (product.categories || []).map((item) => ({ id: String(item.id), name: item.name || item.slug || '' })),
    attributes,
    variationIds: variants,
    images: (product.images || []).map((image) => typeof image === 'string' ? image : image.src || image.url).filter(Boolean),
    url: product.permalink || product.url || null,
    description: String(product.short_description || product.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
    source,
    observedAt: now(),
  };
  return { ...record, sourceHash: contentHash(record) };
}

export function normalizeWooVariation(variation, tenantId, source = 'woocommerce_rest') {
  const attributes = extractWooAttributes(variation.attributes);
  const record = {
    id: `woo_variation_${tenantId}_${variation.id}`,
    tenantId,
    wooId: String(variation.id),
    parentWooId: String(variation.parent || variation.product_id || ''),
    sku: variation.sku || null,
    status: variation.status || 'publish',
    purchasable: variation.purchasable !== false,
    price: variation.price === '' || variation.price == null ? null : Number(variation.price),
    regularPrice: variation.regular_price === '' || variation.regular_price == null ? null : Number(variation.regular_price),
    salePrice: variation.sale_price === '' || variation.sale_price == null ? null : Number(variation.sale_price),
    stockStatus: variation.stock_status || 'unknown',
    stockQuantity: variation.stock_quantity ?? null,
    manageStock: Boolean(variation.manage_stock),
    attributes,
    image: variation.image?.src || variation.image?.url || null,
    observedAt: now(),
    source,
  };
  return { ...record, sourceHash: contentHash(record) };
}

function normalizeWooCustomer(customer, tenantId) {
  const record = { id: `woo_customer_${tenantId}_${customer.id}`, tenantId, wooId: String(customer.id), email: customer.email || null, firstName: customer.first_name || '', lastName: customer.last_name || '', username: customer.username || null, billing: clone(customer.billing || {}), shipping: clone(customer.shipping || {}), observedAt: now() };
  return { ...record, sourceHash: contentHash(record) };
}

function normalizeWooOrder(order, tenantId) {
  const record = { id: `woo_order_${tenantId}_${order.id}`, tenantId, wooId: String(order.id), number: String(order.number || order.id), status: order.status || 'pending', currency: order.currency || 'ARS', total: Number(order.total || 0), customerWooId: order.customer_id ? String(order.customer_id) : null, billing: clone(order.billing || {}), shipping: clone(order.shipping || {}), lineItems: (order.line_items || []).map((item) => ({ productId: item.product_id ? String(item.product_id) : null, variationId: item.variation_id ? String(item.variation_id) : null, name: item.name || '', quantity: Number(item.quantity || 0), total: Number(item.total || 0) })), shippingLines: (order.shipping_lines || []).map((item) => ({ method: item.method_title || item.method_id || '', total: Number(item.total || 0) })), updatedAt: order.date_modified || order.date_created || now(), observedAt: now() };
  return { ...record, sourceHash: contentHash(record) };
}

export function ensureWooSyncState(state) {
  state.wooProducts ||= [];
  state.wooVariations ||= [];
  state.wooCategories ||= [];
  state.wooAttributes ||= [];
  state.wooCustomers ||= [];
  state.wooOrders ||= [];
  state.wooSyncRuns ||= [];
  state.wooSyncCursors ||= [];
  state.commerceEvents ||= [];
  return state;
}

function upsert(list, record, entity, summary) {
  const index = list.findIndex((item) => item.tenantId === record.tenantId && item.wooId === record.wooId);
  if (index < 0) { list.push(record); summary.created += 1; return record; }
  const previous = list[index];
  if (previous.sourceHash === record.sourceHash) { summary.unchanged += 1; return previous; }
  const changedFields = Object.keys(record).filter((key) => JSON.stringify(previous[key]) !== JSON.stringify(record[key]));
  list[index] = { ...previous, ...record, previousHash: previous.sourceHash, changedFields, updatedAt: now() };
  summary.updated += 1;
  return list[index];
}

function normalizedEmail(value) { return String(value || '').trim().toLowerCase(); }
function normalizedPhone(value) { return String(value || '').replace(/[^0-9]/g, ''); }

function projectWooCrm(state, tenantId) {
  for (const wooCustomer of state.wooCustomers.filter((item) => item.tenantId === tenantId)) {
    const email = normalizedEmail(wooCustomer.email);
    const phone = normalizedPhone(wooCustomer.billing?.phone);
    const customer = (state.customers || []).find((item) => item.tenantId === tenantId && ((email && normalizedEmail(item.email) === email) || (phone && normalizedPhone(item.phone) === phone)));
    if (!customer) continue;
    customer.wooCustomerIds = [...new Set([...(customer.wooCustomerIds || []), wooCustomer.wooId])];
    customer.wooMatch = { method: email && normalizedEmail(customer.email) === email ? 'exact_email' : 'exact_phone', verifiedAt: now() };
    for (const order of state.wooOrders.filter((item) => item.tenantId === tenantId && item.customerWooId === wooCustomer.wooId)) customer.verifiedWooOrderIds = [...new Set([...(customer.verifiedWooOrderIds || []), order.id])];
  }
}

export function syncWooFixtures(state, { tenantId = 'horizon-fit', products = [], variations = [], categories = [], attributes = [], customers = [], orders = [], source = 'fixture' } = {}) {
  ensureWooSyncState(state);
  const run = { id: makeId('woo_sync'), tenantId, mode: 'fixture', source, status: 'running', startedAt: now(), entities: {} };
  state.wooSyncRuns.push(run);
  try {
    const mappings = [
      ['products', products, state.wooProducts, (item) => normalizeWooProduct(item, tenantId, source)],
      ['variations', variations, state.wooVariations, (item) => normalizeWooVariation(item, tenantId, source)],
      ['customers', customers, state.wooCustomers, (item) => normalizeWooCustomer(item, tenantId)],
      ['orders', orders, state.wooOrders, (item) => normalizeWooOrder(item, tenantId)],
    ];
    for (const [entity, items, list, transform] of mappings) { const summary = { received: items.length, created: 0, updated: 0, unchanged: 0 }; for (const item of items) upsert(list, transform(item), entity, summary); run.entities[entity] = summary; }
    for (const [key, list, items] of [['categories', state.wooCategories, categories], ['attributes', state.wooAttributes, attributes]]) { const summary = { received: items.length, created: 0, updated: 0, unchanged: 0 }; for (const item of items) upsert(list, { id: `woo_${key}_${tenantId}_${item.id}`, tenantId, wooId: String(item.id), name: item.name || item.slug || '', slug: item.slug || null, count: item.count ?? null, source, observedAt: now(), sourceHash: hash(item) }, key, summary); run.entities[key] = summary; }
    projectWooCrm(state, tenantId);
    const changedProducts = run.entities.products?.created + run.entities.products?.updated || 0;
    if (changedProducts) {
      state.commerceEvents.push({ id: makeId('commerce_event'), tenantId, type: 'inventory.updated', entityType: 'catalog', source: source, changedProducts, createdAt: now() });
      appendAutomationEvent(state, 'inventory.updated', { tenantId, changedProducts }, { tenantId, entityType: 'catalog', source: 'woocommerce_sync', eventId: `${run.id}:inventory.updated` });
      for (const product of products) if (product.stock_status === 'outofstock' || product.in_stock === false) appendAutomationEvent(state, 'inventory.out_of_stock', { tenantId, wooProductId: String(product.id), name: product.name || '' }, { tenantId, entityType: 'product', entityId: String(product.id), source: 'woocommerce_sync', eventId: `${run.id}:inventory.out_of_stock:${product.id}` });
    }
    run.status = 'completed'; run.completedAt = now(); run.totalReceived = Object.values(run.entities).reduce((sum, item) => sum + item.received, 0); run.totalChanged = Object.values(run.entities).reduce((sum, item) => sum + item.created + item.updated, 0);
    return run;
  } catch (error) { run.status = 'failed'; run.error = error.message; run.completedAt = now(); throw error; }
}

export async function syncWooCommerceApi(state, { tenantId = 'horizon-fit', entities = WOO_SYNC_ENTITIES, perPage = 50, modifiedAfter = null } = {}) {
  if (!isWooCommerceConfigured()) throw new Error('woocommerce_sync_not_configured');
  const inputs = { products: [], variations: [], categories: [], attributes: [], customers: [], orders: [] };
  for (const entity of entities) {
    if (!WOO_SYNC_ENTITIES.includes(entity)) continue;
    if (entity === 'variations') {
      const parentIds = inputs.products.map((product) => String(product.id)).filter(Boolean);
      const variations = [];
      for (const parentId of parentIds) {
        for (let page = 1; page <= 100; page += 1) {
          const result = await wooCommerceRequest(`products/${encodeURIComponent(parentId)}/variations`, { page, per_page: Math.min(100, Math.max(1, perPage)) });
          if (!Array.isArray(result) || !result.length) break;
          variations.push(...result.map((variation) => ({ ...variation, parent: variation.parent || parentId })));
          if (result.length < Math.min(100, Math.max(1, perPage))) break;
        }
      }
      inputs.variations = variations;
      continue;
    }
    const pages = [];
    for (let page = 1; page <= 100; page += 1) {
      const params = { page, per_page: Math.min(100, Math.max(1, perPage)) };
      if (modifiedAfter && ['products', 'customers', 'orders'].includes(entity)) params.modified_after = modifiedAfter;
      const endpoint = entity === 'categories' ? 'products/categories' : entity === 'attributes' ? 'products/attributes' : entity;
      const result = await wooCommerceRequest(endpoint, params);
      if (!Array.isArray(result) || !result.length) break;
      pages.push(...result);
      if (result.length < params.per_page) break;
    }
    inputs[entity] = pages;
  }
  return syncWooFixtures(state, { tenantId, ...inputs, source: 'woocommerce_api' });
}

export function wooSyncStatus(state, tenantId) {
  ensureWooSyncState(state);
  const runs = state.wooSyncRuns.filter((run) => run.tenantId === tenantId).slice(-20).reverse();
  return { configured: isWooCommerceConfigured(), products: state.wooProducts.filter((item) => item.tenantId === tenantId).length, variations: state.wooVariations.filter((item) => item.tenantId === tenantId).length, categories: state.wooCategories.filter((item) => item.tenantId === tenantId).length, attributes: state.wooAttributes.filter((item) => item.tenantId === tenantId).length, customers: state.wooCustomers.filter((item) => item.tenantId === tenantId).length, orders: state.wooOrders.filter((item) => item.tenantId === tenantId).length, lastRun: runs[0] || null, runs };
}

export function commerceCatalogIntegrity(state, tenantId) {
  ensureWooSyncState(state);
  const semantic = (state.semanticCatalog || []).filter((item) => item.tenantId === tenantId);
  const sources = Object.fromEntries([...new Set(semantic.map((item) => item.source || 'unknown'))].map((source) => [source, semantic.filter((item) => item.source === source).length]));
  const byProduct = new Map();
  for (const item of semantic) { const key = item.productId || item.auditProductId || item.id; byProduct.set(String(key), [...(byProduct.get(String(key)) || []), item.id]); }
  const duplicateIds = [...byProduct.entries()].filter(([, ids]) => ids.length > 1).map(([productId, ids]) => ({ productId, ids }));
  const localRecords = semantic.filter((item) => item.source === 'local_products').map((item) => ({ id: item.id, productId: item.productId, name: item.name, reason: 'fixture_local_product', distinctFromAudit: !semantic.some((other) => other.source === 'semantic_audit' && other.name === item.name) }));
  const orphanVariations = state.wooVariations.filter((item) => item.tenantId === tenantId && !state.wooProducts.some((product) => product.tenantId === tenantId && product.wooId === item.parentWooId)).map((item) => item.wooId);
  return { semanticTotal: semantic.length, bySource: sources, duplicateIds, localRecords, wooProducts: state.wooProducts.filter((item) => item.tenantId === tenantId).length, wooVariations: state.wooVariations.filter((item) => item.tenantId === tenantId).length, orphanVariations, ok: duplicateIds.length === 0 && orphanVariations.length === 0 };
}

export const testing = { normalizeWooAttributeName, extractWooAttributes, normalizeWooProduct, normalizeWooVariation, ensureWooSyncState, syncWooFixtures, syncWooCommerceApi, wooSyncStatus, commerceCatalogIntegrity, hash };
