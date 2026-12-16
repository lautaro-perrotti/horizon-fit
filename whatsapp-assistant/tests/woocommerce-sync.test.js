import test from 'node:test';
import assert from 'node:assert/strict';
import { testing } from '../src/integrations/woocommerce-sync.js';

const base = () => ({ customers: [{ id: 'customer-1', tenantId: 'tenant-a', email: 'ana@example.com', phone: '+54 11 5555 0000' }], semanticCatalog: [{ id: 'semantic-1', tenantId: 'tenant-a', productId: 'semantic-product-1', name: 'Producto auditado', source: 'semantic_audit' }] });

test('normalizes Woo attributes across Spanish and English taxonomies', () => {
  assert.deepEqual(testing.extractWooAttributes([{ name: 'Talle', options: ['S', 'M'] }, { name: 'Colour', option: 'Negro' }]), { size: ['S', 'M'], color: ['Negro'] });
  assert.equal(testing.normalizeWooAttributeName('pa_size'), 'size');
});

test('fixture sync is idempotent and detects stock/price changes', () => {
  const state = base();
  const product = { id: 10, name: 'Calza Dynamic', slug: 'calza-dynamic', price: '70000', stock_status: 'instock', stock_quantity: 4, attributes: [{ name: 'Size', options: ['S', 'M'] }], images: [{ src: 'https://example.test/calza.jpg' },], permalink: 'https://example.test/calza-dynamic/' };
  const first = testing.syncWooFixtures(state, { tenantId: 'tenant-a', products: [product] });
  const second = testing.syncWooFixtures(state, { tenantId: 'tenant-a', products: [product] });
  const third = testing.syncWooFixtures(state, { tenantId: 'tenant-a', products: [{ ...product, price: '75000', stock_quantity: 1 }] });
  assert.equal(first.entities.products.created, 1);
  assert.equal(second.entities.products.unchanged, 1);
  assert.equal(third.entities.products.updated, 1);
  assert.equal(state.wooProducts[0].price, 75000);
  assert.equal(state.wooProducts[0].stockQuantity, 1);
  assert.equal(state.semanticCatalog[0].name, 'Producto auditado');
});

test('variations preserve parent, size, color, and orphan integrity', () => {
  const state = base();
  testing.syncWooFixtures(state, { tenantId: 'tenant-a', products: [{ id: 10, name: 'Conjunto', variations: [20] }], variations: [{ id: 20, parent: 10, attributes: [{ name: 'Size', option: 'M' }, { name: 'Color', option: 'Azul' }], stock_status: 'instock', stock_quantity: 2 }] });
  assert.equal(state.wooVariations[0].parentWooId, '10');
  assert.deepEqual(state.wooVariations[0].attributes, { size: ['M'], color: ['Azul'] });
  assert.deepEqual(testing.commerceCatalogIntegrity(state, 'tenant-a').orphanVariations, []);
});

test('CRM projection only links exact email or phone matches', () => {
  const state = base();
  testing.syncWooFixtures(state, { tenantId: 'tenant-a', customers: [{ id: 9, email: 'ana@example.com', billing: { phone: '541155550000' } }, { id: 10, email: 'other@example.com' }], orders: [{ id: 90, customer_id: 9, number: '90', total: '1000' }] });
  assert.deepEqual(state.customers[0].wooCustomerIds, ['9']);
  assert.deepEqual(state.customers[0].verifiedWooOrderIds, ['woo_order_tenant-a_90']);
  assert.equal(state.customers.some((item) => item.wooCustomerIds?.includes('10')), false);
});
