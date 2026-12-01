import test from 'node:test';
import assert from 'node:assert/strict';
import { polishReply, naturalReplyDelayMs } from '../src/conversation-style.js';
import { mapStoreProduct, mapStoreVariation, searchStorefrontProducts } from '../src/integrations/woocommerce.js';
import { pendingInboundBatch } from '../src/core/conversations.js';
import { catalogQueryForConversation, isGreetingOnly, orderCredentials, relevantHistoryForInput, resolveProductReference, usableConversationHistory } from '../src/agent.js';
import { supersedePendingAssistantReplies } from '../src/core/reply-queue.js';

test('polishes WhatsApp tone without deleting every emoji or period', () => {
  assert.equal(polishReply('¿Me pasarías tu talle?'), 'Me pasarías tu talle?');
  assert.equal(polishReply('¡Gracias! 😊'), 'Gracias! 😊');
  assert.equal(polishReply('Podrías pasarme el número de pedido? 😊', [{ text: 'Dale 😊' }]), 'Podrías pasarme el número de pedido?');
  assert.equal(polishReply('Lamento el inconveniente 😊'), 'Lamento el inconveniente');
  assert.ok(['Gracias.', 'Gracias'].includes(polishReply('Gracias.')));
  assert.equal(polishReply('La Heaven está $87.000\nQuerés que te guíe con la compra o necesitás otra cosa?'), 'La Heaven está $87.000');
  assert.equal(polishReply('Te paso la Heaven\nQuerés que te reserve una?'), 'Te paso la Heaven\nCuál te gusta más?');
  assert.equal(polishReply('Te paso la Heaven\nCuál preferís para que te reserve la tuya?'), 'Te paso la Heaven\nCuál te gusta más?');
});

test('removes the virtual assistant introduction from real replies', () => {
  assert.equal(polishReply('Hola — soy la asistente virtual de Horizon Fit. Tenemos estas faldas'), 'Tenemos estas faldas');
});

test('reply pacing is bounded by ten seconds after the last inbound message', () => {
  const now = Date.now();
  const delay = naturalReplyDelayMs({ messageId: 'msg_1', reply: 'Te paso dos opciones', receivedAt: new Date(now).toISOString(), now });
  assert.ok(delay >= 900 && delay <= 4500);
  assert.equal(naturalReplyDelayMs({ messageId: 'msg_1', reply: 'Te paso dos opciones', receivedAt: new Date(now - 6000).toISOString(), now }), 0);
  assert.equal(naturalReplyDelayMs({ messageId: 'msg_1', reply: 'Te paso dos opciones', receivedAt: new Date(now - 11000).toISOString(), now }), 0);
});

test('Store API product mapping uses minor currency units and actual attributes', () => {
  const product = mapStoreProduct({ id: 42, name: 'Calza negra', slug: 'calza-negra', is_in_stock: true, prices: { price: '3599000', currency_minor_unit: 2, currency_code: 'ARS' }, attributes: [{ name: 'Talle', terms: [{ name: 'M' }, { name: 'L' }] }] }, 'https://horizonfit.com.ar');
  assert.equal(product.price, 35990);
  assert.deepEqual(product.sizes, ['M', 'L']);
  assert.equal(product.url, 'https://horizonfit.com.ar/product/calza-negra/');
  assert.deepEqual(mapStoreVariation({ id: 55, variation: 'Talle: M, Color: Negro', is_in_stock: true, is_purchasable: true, prices: { price: '3599000', currency_minor_unit: 2 } }), { id: '55', size: 'M', color: 'Negro', isInStock: true, isPurchasable: true, price: 35990 });
});

test('catalog search asks WooCommerce for a product term instead of a whole customer sentence', async () => {
  const originalFetch = globalThis.fetch;
  let requested;
  globalThis.fetch = async (url) => { const current = new URL(url); if (current.searchParams.has('search')) requested = current; return { ok: true, json: async () => current.searchParams.get('type') === 'variation' ? [{ id: 55, parent: 42, variation: 'Talle: M, Color: Negro', is_in_stock: true, is_purchasable: true, prices: { price: '3599000', currency_minor_unit: 2 } }] : [{ id: 42, name: 'Calza negra', slug: 'calza-negra', is_in_stock: true, prices: { price: '3599000', currency_minor_unit: 2, currency_code: 'ARS' } }] }; };
  try {
    const found = await searchStorefrontProducts('Hola, qué calzas tienen disponibles?');
    assert.equal(requested.pathname, '/wp-json/wc/store/v1/products');
    assert.equal(requested.searchParams.get('search'), 'calza');
    assert.equal(found[0].name, 'Calza negra');
    assert.equal(found[0].variants[0].size, 'M');
  } finally { globalThis.fetch = originalFetch; }
});

test('pending batch excludes processed inbound and respects operator control', () => {
  const state = { conversations: [{ id: 'c', agentPending: true, assistantEnabled: true, humanState: 'assistant', agentPendingMessageIds: ['m2'] }], messages: [
    { id: 'm1', conversationId: 'c', direction: 'inbound', text: 'Hola', createdAt: '2026-01-01T00:00:00Z', agentProcessedAt: '2026-01-01T00:00:01Z' },
    { id: 'm2', conversationId: 'c', direction: 'inbound', text: 'Busco calzas', createdAt: '2026-01-01T00:00:02Z' },
  ] };
  assert.deepEqual(pendingInboundBatch(state, 'c').map((item) => item.id), ['m2']);
  state.conversations[0].humanState = 'human';
  assert.deepEqual(pendingInboundBatch(state, 'c'), []);
});

test('the model receives the current request without an inferred product category', () => {
  assert.equal(catalogQueryForConversation('Y la Heaven cuánto sale?', [{ direction: 'inbound', text: 'Busco una calza negra talle M' }]), 'Y la Heaven cuánto sale?');
  assert.equal(catalogQueryForConversation('Ahora busco un top', [{ direction: 'inbound', text: 'Busco una calza negra' }]), 'Ahora busco un top');
});

test('a greeting or explicit non-product question does not inherit stale product context', () => {
  const history = [{ direction: 'inbound', text: 'Busco faldas' }, { direction: 'outbound', status: 'read', text: 'Tenemos dos faldas' }];
  assert.equal(isGreetingOnly('Hola'), true);
  assert.equal(catalogQueryForConversation('Hola', history), '');
  assert.equal(catalogQueryForConversation('Cuanto tardan los envios', history), 'Cuanto tardan los envios');
  assert.deepEqual(relevantHistoryForInput('Hola', history), []);
});

test('failed assistant messages never become model memory', () => {
  const history = usableConversationHistory([
    { direction: 'inbound', status: 'received', text: 'Hola' },
    { direction: 'outbound', status: 'failed', text: 'Respuesta que el cliente nunca vio' },
    { direction: 'outbound', status: 'read', text: 'Respuesta entregada' },
  ]);
  assert.deepEqual(history.map((message) => message.text), ['Hola', 'Respuesta entregada']);
});

test('a new topic, a greeting and a thanks do not retrieve an old product', () => {
  const history = [
    { direction: 'inbound', status: 'received', text: 'Busco faldas' },
    { direction: 'outbound', status: 'read', text: 'Falda Zenith wine' },
    { direction: 'inbound', status: 'received', text: 'Hola' },
  ];
  assert.deepEqual(relevantHistoryForInput('Tops', history), []);
  assert.deepEqual(relevantHistoryForInput('El segundo', history), history);
  assert.equal(catalogQueryForConversation('Tops', history), 'Tops');
  assert.equal(catalogQueryForConversation('Gracias', history), '');
  assert.equal(catalogQueryForConversation('Como formó River en 2018?', history), 'Como formó River en 2018?');
});

test('order verification combines only customer-provided data across messages', () => {
  const history = [
    { direction: 'inbound', text: 'Mi pedido es el #4469' },
    { direction: 'outbound', status: 'read', text: 'Escribime a otro@example.com' },
    { direction: 'inbound', text: 'cliente@example.com' },
  ];
  assert.deepEqual(orderCredentials('', history), { orderId: '4469', email: 'cliente@example.com', phone: '' });
  assert.deepEqual(orderCredentials('', [...history, { direction: 'inbound', text: 'Perdón, el pedido correcto es #4470' }]), { orderId: '4470', email: 'cliente@example.com', phone: '' });
});

test('ordinal references resolve against the last delivered list, not a new search order', () => {
  const history = [
    { direction: 'outbound', status: 'read', productRefs: [{ id: '1', name: 'Opción azul' }, { id: '2', name: 'Opción verde' }] },
    { direction: 'inbound', text: 'Cuánto sale el envío?' },
    { direction: 'outbound', status: 'read', productRefs: [{ id: '1', name: 'Opción azul' }] },
  ];
  assert.deepEqual(resolveProductReference('mejor el primero', history), { id: '1', name: 'Opción azul' });
  assert.equal(resolveProductReference('la segunda', history), null);
  assert.equal(resolveProductReference('la tercera', history), null);
});

test('plural and typo product searches query the same WooCommerce term', async () => {
  const originalFetch = globalThis.fetch;
  const terms = [];
  globalThis.fetch = async (url) => {
    const current = new URL(url);
    if (current.searchParams.has('search')) terms.push(current.searchParams.get('search'));
    return { ok: true, json: async () => current.searchParams.get('type') === 'variation' ? [] : [{ id: 42, name: 'Top Dynamic green', slug: 'top-dynamic-green', is_in_stock: true, prices: { price: '6700000', currency_minor_unit: 2 } }] };
  };
  try {
    for (const query of ['Top', 'Tops', 'Necesito tops', 'Busco un top']) await searchStorefrontProducts(query);
    assert.deepEqual(terms, ['top', 'top', 'top', 'top']);
  } finally { globalThis.fetch = originalFetch; }
});

test('a previously unseen category and attribute are recovered from WooCommerce data', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const current = new URL(url);
    return { ok: true, json: async () => current.searchParams.get('type') === 'variation' ? [] : [
      { id: 91, name: 'Chaqueta Aura violeta', slug: 'chaqueta-aura-violeta', categories: [{ name: 'Chaquetas' }], attributes: [{ name: 'Color', terms: [{ name: 'Violeta' }] }], is_in_stock: true, prices: { price: '7400000', currency_minor_unit: 2 } },
      { id: 92, name: 'Chaqueta Aura gris', slug: 'chaqueta-aura-gris', categories: [{ name: 'Chaquetas' }], attributes: [{ name: 'Color', terms: [{ name: 'Gris' }] }], is_in_stock: true, prices: { price: '7400000', currency_minor_unit: 2 } },
    ] };
  };
  try {
    const found = await searchStorefrontProducts('Busco chaquetas violetas');
    assert.deepEqual(found.map((item) => item.id), ['91']);
  } finally { globalThis.fetch = originalFetch; }
});

test('new inbound or operator takeover cancels only queued automatic replies', () => {
  const state = { outbox: [
    { messageId: 'a', conversationId: 'c', source: 'assistant', status: 'pending_send' },
    { messageId: 'h', conversationId: 'c', source: 'human', status: 'pending_send' },
    { messageId: 's', conversationId: 'c', source: 'assistant', status: 'sent' },
  ], messages: [{ id: 'a', status: 'queued' }, { id: 'h', status: 'queued' }, { id: 's', status: 'sent' }] };
  assert.equal(supersedePendingAssistantReplies(state, 'c'), 1);
  assert.deepEqual(state.outbox.map((item) => item.status), ['superseded', 'pending_send', 'sent']);
  assert.equal(state.messages[0].status, 'superseded');
});
