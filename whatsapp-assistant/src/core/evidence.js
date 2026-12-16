import crypto from 'node:crypto';

const TTL = { price: 60_000, stock: 60_000, stock_general: 60_000, url: 10 * 60_000, image: 10 * 60_000, size_table: 60 * 60_000, policy: 60 * 60_000, order_status: 60_000 };

export function evidenceFromTool({ tenantId, tool, result, at = Date.now() }) {
  const facts = [];
  const add = (source, entity, field, value, extra = {}) => {
    if (value == null || value === '') return;
    facts.push({ evidenceId: crypto.randomUUID(), tenantId, tool, source, entity, field, value, observedAt: new Date(at).toISOString(), expiresAt: new Date(at + (TTL[field] || TTL.policy)).toISOString(), validated: true, ...extra });
  };
  if (tool === 'search_products') for (const product of result?.products || []) {
    if (product.source !== 'woocommerce_store_api') continue;
    const entity = { type: 'product', id: String(product.id), name: product.name };
    add(product.source, entity, 'url', product.url);
    if (product.sizeTable) add(product.source, entity, 'size_table', JSON.stringify(product.sizeTable));
    add(product.source, entity, 'price', product.price, { currency: product.currency || 'ARS' });
    add(product.source, entity, 'transfer_price', product.transferPrice, { currency: product.currency || 'ARS' });
    if (['instock', 'outofstock'].includes(product.stockStatus)) add(product.source, entity, 'stock_general', product.stockStatus === 'instock');
    if (product.variants) for (const variant of product.variants) {
      const variantEntity = { ...entity, variantId: String(variant.id), size: variant.size || null, color: variant.color || null };
      if (variant.price != null) add(product.source, variantEntity, 'price', variant.price, { currency: product.currency || 'ARS' });
      add(product.source, variantEntity, 'stock', variant.isInStock === true && variant.isPurchasable === true);
    }
  }
  if (['search_knowledge_base', 'get_payment_methods', 'get_business_information'].includes(tool)) for (const item of Array.isArray(result) ? result : []) {
    if (item.status !== 'published' || !item.id) continue;
    add(item.source || 'published_knowledge', { type: 'knowledge', id: item.id, title: item.title }, 'policy', item.content, { url: item.url || null });
  }
  if (tool === 'get_customer_order' && result?.authorized && result.order) add('woocommerce_order', { type: 'order', id: String(result.order.number) }, 'order_status', result.order.status);
  return facts;
}

export function currentEvidence(facts, tenantId, at = Date.now()) {
  return facts.filter((fact) => fact.tenantId === tenantId && fact.validated && new Date(fact.expiresAt).getTime() > at);
}
