import assert from 'node:assert/strict';
import test from 'node:test';
import { isLikelyOutOfScope } from '../src/agent.js';
import { buildTurnContext } from '../src/core/context-builder.js';
import { syncCommercialContextDelivery } from '../src/core/context-builder.js';
import { catalogParentCategory, searchStorefrontProducts } from '../src/integrations/woocommerce.js';
import { composeCapabilityFallback } from '../src/core/output-gateway.js';
import { parseCommercialIntent } from '../src/core/commercial-intent.js';

const now = Date.parse('2026-12-11T20:35:00Z');
const references = [133, 142, 154].map((id) => ({ id: String(id), name: 'Calza Dynamic' }));
const history = [{ direction: 'outbound', channel: 'whatsapp', status: 'read', text: '¿Querés que revise algún talle?', productRefs: references, turnId: 'catalog-turn', createdAt: '2026-12-11T20:34:46Z' }];

test('a read collection remains focused for both comparison phrasings', () => {
  for (const text of ['¿Cuál es el mejor?', '¿Cuál me recomendás?']) {
    const context = buildTurnContext({ text, history, now });
    assert.deepEqual(context.focusRefs, references);
    assert.equal(isLikelyOutOfScope(text, context), false);
  }
});

test('expired references cannot focus an ordinal', () => {
  assert.deepEqual(buildTurnContext({ text: 'el segundo en S', history, now: now + 48 * 60_000 }).focusRefs, []);
});

test('a catalogue draft rejected for URLs, price and policy recovers in the same domain', () => {
  const draft = composeCapabilityFallback({
    intent: 'search', reasons: ['unverified_url', 'unverified_price_entity', 'unverified_policy'], evidence: [],
  });
  assert.doesNotMatch(draft.reply, /qué pasó con la compra|devoluciones|condiciones/i);
});

test('semantic preferences are query intent and do not become literal WooCommerce terms', async () => {
  assert.deepEqual(parseCommercialIntent('Quiero una malla apretadita en M'), {
    kind: 'search', category: 'calza', family: null, size: 'M', color: null, excludedColor: null, priceMax: null,
    preferences: { fit: 'tight' }, reference: false, ordinal: null, wantsRelated: false, relative: false,
    comparesLength: false, prefersShorter: false, comparesPrice: false, prefersExpensive: false,
  });
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (resource) => {
    const url = new URL(resource);
    requests.push(url);
    if (url.searchParams.get('type') === 'variation') return Response.json([{ id: 501, parent: 500, variation: 'Size: M, Colour: Negro', is_in_stock: true, is_purchasable: true, prices: { price: '7000000', currency_minor_unit: 2 } }]);
    return Response.json([{ id: 500, name: 'Calza Dynamic Negro', slug: 'calza-dynamic-negro', sku: '001-CAL-NEG', type: 'variable', categories: [{ name: 'Calzas', slug: 'calzas' }], attributes: [{ name: 'Colour', terms: [{ name: 'Negro' }] }], is_purchasable: true, is_in_stock: true, prices: { price: '7000000', currency_code: 'ARS', currency_minor_unit: 2 } }]);
  };
  try {
    const result = await searchStorefrontProducts('Quiero una calza apretadita en M');
    assert.deepEqual(result.map((item) => [item.id, item.selectedVariant?.size]), [['500', 'M']]);
    assert.ok(requests.every((url) => !url.searchParams.has('search')));
  } finally { globalThis.fetch = originalFetch; }
});

test('known WooCommerce taxonomy conflicts do not turn Zenith skirts into shorts', () => {
  assert.equal(catalogParentCategory({ id: 552, name: 'Falda Zenith Bordó', slug: 'falda-zenith-bordo', sku: '004-FAL-BOR', categories: [{ name: 'Shorts', slug: 'shorts' }] }), 'falda');
  assert.equal(catalogParentCategory({ id: 560, name: 'Falda Zenith Azul', slug: 'falda-zenith-azul', sku: '004-FAL-AZU', categories: [{ name: 'Shorts', slug: 'shorts' }] }), 'falda');
  assert.equal(catalogParentCategory({ id: 506, name: 'Short Destiny Negro', slug: 'short-destiny-negro', sku: '005-SHO-NEG', categories: [{ name: 'Shorts', slug: 'shorts' }] }), 'short');
});

test('queued WhatsApp catalog replies do not activate references before delivery', () => {
  const references = [{ id: '133', name: 'Calza Dynamic' }];
  const history = [{ direction: 'outbound', channel: 'whatsapp', status: 'sent', text: 'Te paso una opción', productRefs: references, turnId: 't1', createdAt: new Date().toISOString() }];
  const context = buildTurnContext({ text: '¿Cuál me recomendás?', history, previous: { category: 'calza', turnId: 't1', deliveryStatus: 'queued', expiresAt: Date.now() + 60_000 } });
  assert.deepEqual(context.focusRefs, []);
  const state = { messages: [{ id: 'm1', conversationId: 'c1', tenantId: 'horizon-fit', turnId: 't1', referenceCollection: { items: references } }], conversations: [{ id: 'c1', tenantId: 'horizon-fit', commercialContext: { turnId: 't1', deliveryStatus: 'sent' } }] };
  syncCommercialContextDelivery(state, 'm1', 'delivered');
  assert.equal(state.conversations[0].commercialContext.deliveryStatus, 'delivered');
});
