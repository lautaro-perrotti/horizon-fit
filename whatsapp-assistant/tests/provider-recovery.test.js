import assert from 'node:assert/strict';
import test from 'node:test';
import { testing } from '../src/agent.js';
import { validateDraftResponse } from '../src/core/output-gateway.js';

const scope = { tenantId: 'horizon-fit', allowedTenantId: 'horizon-fit', conversationId: 'c1', contactId: 'u1' };
const noTool = () => assert.fail('This response should not call a tool');

test('a retired primary switches to the backup and skips the retired model during cooldown', async () => {
  const calls = [];
  const cooldowns = new Map();
  const options = {
    primary: 'primary',
    backup: 'backup',
    cooldowns,
    async request(model) {
      calls.push(model);
      if (model === 'primary') throw Object.assign(new Error('Model not found'), { status: 404, meta: { code: 'model_not_found' } });
      return { output: [] };
    },
  };
  assert.equal((await testing.requestOpenAIWithFallback(options)).model, 'backup');
  assert.equal((await testing.requestOpenAIWithFallback(options)).model, 'backup');
  assert.deepEqual(calls, ['primary', 'backup', 'backup']);
});

test('transient model failures switch for the turn, while invalid credentials fail immediately', async () => {
  const calls = [];
  const options = {
    primary: 'primary', backup: 'backup', cooldowns: new Map(),
    async request(model) {
      calls.push(model);
      if (model === 'primary') throw Object.assign(new Error('Service unavailable'), { status: 503 });
      return { output: [] };
    },
  };
  const first = await testing.requestOpenAIWithFallback(options);
  await testing.requestOpenAIWithFallback({ ...options, preferred: first.model });
  assert.deepEqual(calls, ['primary', 'backup', 'backup']);
  await assert.rejects(testing.requestOpenAIWithFallback({
    ...options,
    async request(model) {
      assert.equal(model, 'primary');
      throw Object.assign(new Error('Unauthorized'), { status: 401 });
    },
  }), /Unauthorized/);
});

test('provider outage keeps greetings and explicit human requests working', async () => {
  for (const [text, shouldHandoff, expected] of [
    ['hola bot', false, /¡Hola!/],
    ['quiero hablar con una persona', true, /Te paso con una persona/],
  ]) {
    const result = await testing.recoverCustomerReply({ text, history: [], scope, shouldHandoff, executeTool: noTool });
    assert.match(result.reply, expected);
  }
});

test('provider outage answers a product request using verified catalog evidence', async () => {
  const url = 'https://horizonfit.com.ar/producto/short-prueba/';
  const result = await testing.recoverCustomerReply({
    text: 'ok ya estás recuperado? quiero shorts',
    history: [],
    scope,
    async executeTool(name, args) {
      assert.equal(name, 'search_products');
      assert.equal(args.query, 'quiero shorts');
      return { products: [{ id: '12', name: 'Short Prueba', url, price: 12000, source: 'woocommerce_store_api' }] };
    },
  });
  assert.match(result.reply, /Short Prueba/);
  assert.equal(result.productRefs[0].url, url);
  assert.equal(validateDraftResponse({ reply: result.reply, evidence: result.evidence, tenantId: scope.tenantId }).ok, true);
});

test('catalog outage preserves a useful next step without claiming inventory', async () => {
  const result = await testing.recoverCustomerReply({
    text: 'quiero shorts',
    history: [],
    scope,
    async executeTool() { throw new Error('catalog unavailable'); },
  });
  assert.match(result.reply, /modelo o el talle/);
  assert.doesNotMatch(result.reply, /inconveniente técnico|en stock|https?:\/\//i);
  assert.deepEqual(result.productRefs, []);
  assert.equal(result.toolCalls[0].status, 'error');
});

test('provider outage does not query or disclose private orders', async () => {
  const result = await testing.recoverCustomerReply({
    text: 'seguimiento de mi pedido #12345, correo: prueba@example.com',
    history: [],
    scope,
    executeTool: noTool,
  });
  assert.match(result.reply, /Tengo los datos del pedido/);
  assert.doesNotMatch(result.reply, /12345|example\.com/);
});
