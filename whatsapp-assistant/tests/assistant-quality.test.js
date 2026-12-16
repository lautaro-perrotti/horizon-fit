import test from 'node:test';
import assert from 'node:assert/strict';
import { polishReply, naturalReplyDelayMs } from '../src/conversation-style.js';
import { mapProduct, mapStoreProduct, mapStoreVariation, normalizePublicProductUrl, searchStorefrontProducts } from '../src/integrations/woocommerce.js';
import { pendingInboundBatch } from '../src/core/conversations.js';
import { catalogQueryForConversation, composeOutOfScopeReply, formatInboundBatch, isGreetingOnly, isLikelyOutOfScope, orderCredentials, relevantHistoryForInput, resolveProductReference, usableConversationHistory } from '../src/agent.js';
import { supersedePendingAssistantReplies } from '../src/core/reply-queue.js';
import { buildTurnContext } from '../src/core/context-builder.js';
import { buildWhatsAppTypingPayload } from '../src/meta.js';
import { createWhatsAppCloudAdapter } from '../src/channels/whatsapp.js';
import { mergeKnowledgeSources } from '../src/integrations/store-information.js';
import { calculateTransferPrice } from '../src/core/commercial-config.js';
import { evidenceFromTool } from '../src/core/evidence.js';
import { validateDraftResponse } from '../src/core/output-gateway.js';
import { testing as storeTesting } from '../src/store.js';

test('preserves correct WhatsApp punctuation, spelling, emojis and periods', () => {
  assert.equal(polishReply('¿Me pasarías tu talle?'), '¿Me pasarías tu talle?');
  assert.equal(polishReply('¡Gracias! 😊'), '¡Gracias! 😊');
  assert.equal(polishReply('Podrías pasarme el número de pedido? 😊', [{ text: 'Dale 😊' }]), 'Podrías pasarme el número de pedido? 😊');
  assert.equal(polishReply('Lamento el inconveniente 😊'), 'Lamento el inconveniente 😊');
  assert.equal(polishReply('Gracias.'), 'Gracias.');
  assert.equal(polishReply('La Heaven está $87.000\nQuerés que te guíe con la compra o necesitás otra cosa?'), 'La Heaven está $87.000\nQuerés que te guíe con la compra o necesitás otra cosa?');
  assert.equal(polishReply('Te paso la Heaven\nQuerés que te reserve una?'), 'Te paso la Heaven\nQuerés que te reserve una?');
  assert.equal(polishReply('Te paso la Heaven\nCuál preferís para que te reserve la tuya?'), 'Te paso la Heaven\nCuál preferís para que te reserve la tuya?');
});

test('live knowledge wins by title and local knowledge fills an empty live source', () => {
  const result = mergeKnowledgeSources([
    { id: 'store:payments', title: 'Medios de pago', status: 'published', content: 'Fuente live' },
    { id: 'store:empty', title: 'Vacía', status: 'published', content: '' },
  ], [
    { id: 'kb_payments', title: 'Medios de pago', status: 'published', content: 'Fuente local desactualizada' },
    { id: 'kb_shipping', title: 'Envíos y entregas', status: 'published', content: 'Fuente local de respaldo' },
  ]);
  assert.deepEqual(result.map((item) => item.content), ['Fuente live', 'Fuente local de respaldo']);
});

test('relevant local knowledge is not displaced by vague live pages', () => {
  const result = mergeKnowledgeSources([
    ...Array.from({ length: 4 }, (_, index) => ({ id: `store:generic-${index}`, title: `Página genérica ${index}`, status: 'published', content: 'Contenido live' })),
  ], [{ id: 'kb_store_presence', title: 'Local, tienda física y tienda online', status: 'published', content: 'No contamos con local físico.' }]);
  assert.ok(result.some((item) => item.id === 'kb_store_presence'));
});

test('does not rewrite a generated sentence after the model', () => {
  const reply = '¡Hola! ¿Cómo estás? Soy el asistente virtual de Horizon Fit.';
  assert.equal(polishReply(reply), reply);
});

test('replies are sent immediately after processing without artificial typing delay', () => {
  const now = Date.now();
  const delay = naturalReplyDelayMs({ messageId: 'msg_1', reply: 'Te paso dos opciones', receivedAt: new Date(now).toISOString(), now });
  assert.equal(delay, 0);
  assert.equal(naturalReplyDelayMs({ messageId: 'msg_1', reply: 'Te paso dos opciones', receivedAt: new Date(now - 6000).toISOString(), now }), 0);
  assert.equal(naturalReplyDelayMs({ messageId: 'msg_1', reply: 'Te paso dos opciones', receivedAt: new Date(now - 11000).toISOString(), now }), 0);
});

test('Store API product mapping uses minor currency units and actual attributes', () => {
  const product = mapStoreProduct({ id: 42, name: 'Calza negra', slug: 'calza-negra', is_in_stock: true, prices: { price: '3599000', currency_minor_unit: 2, currency_code: 'ARS' }, attributes: [{ name: 'Talle', terms: [{ name: 'M' }, { name: 'L' }] }] }, 'https://horizonfit.com.ar');
  assert.equal(product.price, 35990);
  assert.deepEqual(product.sizes, ['M', 'L']);
  assert.equal(product.url, 'https://horizonfit.com.ar/producto/calza-negra/');
  assert.deepEqual(mapStoreVariation({ id: 55, variation: 'Talle: M, Color: Negro', is_in_stock: true, is_purchasable: true, prices: { price: '3599000', currency_minor_unit: 2 } }), { id: '55', size: 'M', color: 'Negro', isInStock: true, isPurchasable: true, price: 35990 });
});

test('product URLs use the public storefront only for internal product links', () => {
  const origins = { api: 'https://api.horizonfit.com.ar', storefront: 'https://horizonfit.com.ar' };
  assert.equal(normalizePublicProductUrl('https://api.horizonfit.com.ar/product/calza-negra/?utm_source=chat', origins), 'https://horizonfit.com.ar/producto/calza-negra/?utm_source=chat');
  assert.equal(normalizePublicProductUrl('https://tracking.example/product/calza-negra/', origins), 'https://tracking.example/product/calza-negra/');
  assert.equal(mapProduct({ id: 42, name: 'Calza negra', slug: 'calza-negra', price: '67000', regular_price: '67000', permalink: 'https://api.horizonfit.com.ar/product/calza-negra/?ref=woo' }).url, 'https://horizonfit.com.ar/producto/calza-negra/?ref=woo');
});

test('current set members always use their real public product names and URLs', () => {
  const products = [
    ['Top Dynamic white', 'top-dynamic-white'],
    ['Calza Dynamic white', 'calza-dynamic-white'],
    ['Campera Dynamic white', 'campera-dynamic-white'],
    ['Short Dynamic white', 'short-dynamic-white'],
  ].map(([name, slug], id) => mapStoreProduct({ id: id + 1, name, slug, is_in_stock: true, prices: { price: '10000', currency_minor_unit: 2, currency_code: 'ARS' } }, 'https://horizonfit.com.ar'));
  assert.deepEqual(products.map((product) => product.url), [
    'https://horizonfit.com.ar/producto/top-dynamic-white/',
    'https://horizonfit.com.ar/producto/calza-dynamic-white/',
    'https://horizonfit.com.ar/producto/campera-dynamic-white/',
    'https://horizonfit.com.ar/producto/short-dynamic-white/',
  ]);
  assert.ok(products.every((product) => !product.url.includes('/coleccion/')));
});

test('transfer price is calculated deterministically from the current product price', () => {
  assert.equal(calculateTransferPrice(67000), 60300);
  const evidence = [
    ...evidenceFromTool({ tenantId: 'horizon-fit', tool: 'search_products', result: { products: [{ id: '42', name: 'Calza negra', source: 'woocommerce_store_api', price: 67000, transferPrice: 60300, currency: 'ARS', url: 'https://horizonfit.com.ar/product/calza-negra/' }] } }),
    ...evidenceFromTool({ tenantId: 'horizon-fit', tool: 'search_knowledge_base', result: [{ id: 'kb_transfer_discount', title: 'Descuento por transferencia', status: 'published', content: 'Todos los productos tienen 10% de descuento pagando mediante transferencia bancaria.', source: 'published_knowledge' }] }),
  ];
  assert.equal(validateDraftResponse({ reply: 'La Calza negra te queda en $60.300 pagando por transferencia.', evidence, tenantId: 'horizon-fit' }).ok, true);
});

test('commercial knowledge migration replaces the legacy transfer policy and adds online-only store presence', () => {
  const state = { knowledge: [{ id: 'kb_payments', tenantId: 'horizon-fit', title: 'Medios de pago', type: 'policy', status: 'published', content: 'La transferencia aparece cuando está disponible.' }], meta: {} };
  storeTesting.normalizeState(state);
  assert.match(state.knowledge.find((item) => item.id === 'kb_payments').content, /Todos los productos.*10%/i);
  assert.match(state.knowledge.find((item) => item.id === 'kb_store_presence').content, /No contamos con local físico/i);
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

test('commercial continuations keep the presented collection and do not enter the scope guard', () => {
  const history = [{ direction: 'outbound', status: 'read', text: 'Te muestro estas tres opciones: azul, verde y celeste. ¿Querés que revise algún talle?', createdAt: new Date().toISOString(), productRefs: [{ id: 'blue', name: 'Top Dynamic blue' }, { id: 'green', name: 'Top Dynamic green' }, { id: 'sky', name: 'Top Dynamic sky blue' }] }];
  const context = buildTurnContext({ text: 'Que no sea negro', history });
  assert.equal(isLikelyOutOfScope('Que no sea negro', context), false);
  assert.deepEqual(context.focusRefs.map((item) => item.id), ['blue', 'green', 'sky']);
  const ordinalContext = buildTurnContext({ text: 'El segundo en M', history });
  assert.equal(isLikelyOutOfScope('El segundo en M', ordinalContext), false);
  assert.deepEqual(resolveProductReference('El segundo en M', history), { id: 'green', name: 'Top Dynamic green' });
});

test('WhatsApp typing indicator uses the original inbound WAMID and marks it read', () => {
  assert.deepEqual(buildWhatsAppTypingPayload('wamid.inbound-1'), { messaging_product: 'whatsapp', status: 'read', message_id: 'wamid.inbound-1', typing_indicator: { type: 'text' } });
  assert.equal(typeof createWhatsAppCloudAdapter().sendTypingIndicator, 'function');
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

test('preserves paragraphs and UTF-8 while polishing conversational replies', () => {
  assert.equal(polishReply('Sí, obvio! 😊\n\nHacemos envíos a todo el país 🚚\n\n¿De qué localidad sos?'), 'Sí, obvio! 😊\n\nHacemos envíos a todo el país 🚚\n\n¿De qué localidad sos?');
});

test('separates list items without breaking multiline item details', () => {
  assert.equal(polishReply('• Producto A\n  Talles S y M\n• Producto B\n• Producto C'), '• Producto A\n  Talles S y M\n\n• Producto B\n\n• Producto C');
  assert.equal(polishReply('1. Payway\n2. Mercado Pago\n3. Transferencia'), '1. Payway\n\n2. Mercado Pago\n\n3. Transferencia');
});

test('scope guard redirects unrelated turns without hardcoding a specific external topic', () => {
  assert.equal(isLikelyOutOfScope('Como formaba River en 2015'), true);
  assert.equal(isLikelyOutOfScope('Quién ganó el mundial de 2010?'), true);
  assert.equal(isLikelyOutOfScope('Qué ropa me conviene para jugar al fútbol?'), false);
  assert.equal(isLikelyOutOfScope('Hola, como va?'), false);
  assert.equal(isLikelyOutOfScope('¿Hacen envíos al interior?'), false);
  assert.match(composeOutOfScopeReply('Como formaba River en 2015'), /Horizon Fit|productos|talles|stock/i);
});

test('batch formatting preserves every inbound message and its order', () => {
  const formatted = formatInboundBatch([
    { id: 'm1', text: 'Hola' },
    { id: 'm2', text: 'Estoy buscando una calza' },
    { id: 'm3', text: 'Negra y talle M' },
  ]);
  assert.match(formatted, /Mensaje 1[\s\S]*Hola/);
  assert.match(formatted, /Mensaje 2[\s\S]*Estoy buscando una calza/);
  assert.match(formatted, /Mensaje 3[\s\S]*Negra y talle M/);
  assert.ok(formatted.indexOf('Mensaje 1') < formatted.indexOf('Mensaje 2'));
  assert.ok(formatted.indexOf('Mensaje 2') < formatted.indexOf('Mensaje 3'));
});

test('pending batch keeps all unprocessed consecutive messages instead of truncating them', () => {
  const messages = Array.from({ length: 10 }, (_, index) => ({ id: `m${index + 1}`, conversationId: 'c', direction: 'inbound', text: `Mensaje ${index + 1}`, createdAt: `2026-01-01T00:00:${String(index).padStart(2, '0')}Z` }));
  const state = { conversations: [{ id: 'c', agentPending: true, assistantEnabled: true, humanState: 'assistant', agentPendingMessageIds: messages.map((item) => item.id) }], messages };
  assert.equal(pendingInboundBatch(state, 'c').length, 10);
});
