import test from 'node:test';
import assert from 'node:assert/strict';
import { testing } from '../src/core/shipping.js';

test('shipping rules quote, free threshold, and missing province', () => {
  const state = {};
  testing.importShippingRules(state, { tenantId: 'tenant-a', source: 'fixture', rules: [{ id: 'caba', province: 'CABA', amount: 5303, freeThreshold: 150000 }, { id: 'pba', province: 'Buenos Aires', amount: 11450, freeThreshold: 150000 }, { id: 'rest', province: 'Córdoba', amount: 22100, freeThreshold: 150000 }] });
  assert.equal(testing.calculateShippingQuote(state, { tenantId: 'tenant-a', subtotal: 100000, province: 'Ciudad Autónoma de Buenos Aires' }).amount, 5303);
  assert.equal(testing.calculateShippingQuote(state, { tenantId: 'tenant-a', subtotal: 150000, province: 'CABA' }).status, 'free');
  assert.equal(testing.calculateShippingQuote(state, { tenantId: 'tenant-a', subtotal: 100000 }).status, 'needs_input');
});

test('shipping never invents a tariff and keeps estimate separate from Woo final', () => {
  const state = {};
  testing.importShippingRules(state, { tenantId: 'tenant-a', source: 'fixture', rules: [{ id: 'zone-a', province: 'Buenos Aires', zone: 'interior', amount: 12000 }] });
  const quote = testing.calculateShippingQuote(state, { tenantId: 'tenant-a', province: 'Buenos Aires', zone: 'capital', subtotal: 2000 });
  assert.equal(quote.status, 'unavailable');
  const valid = testing.calculateShippingQuote(state, { tenantId: 'tenant-a', province: 'Buenos Aires', zone: 'interior', subtotal: 2000 });
  assert.equal(valid.estimated, true);
  assert.equal(valid.wooFinalRequired, true);
});

test('shipping rules stay tenant isolated and reject production fixtures', () => {
  const state = {};
  assert.throws(() => testing.importShippingRules(state, { tenantId: 'tenant-a', rules: [{ id: 'bad', production: true, amount: 1 }] }), /production_fixture_blocked/);
  testing.importShippingRules(state, { tenantId: 'tenant-a', rules: [{ id: 'a', province: 'CABA', amount: 1 }] });
  assert.equal(testing.shippingMetrics(state, 'tenant-b').rules, 0);
});
