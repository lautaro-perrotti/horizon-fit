import test from 'node:test';
import assert from 'node:assert/strict';
import { testing as semantic } from '../src/core/semantic-catalog.js';

function baseState() {
  return { tenants: [{ id: 'horizon-fit' }], products: [{ id: 'fixture-top', tenantId: 'horizon-fit', name: 'Top Dynamic negro', category: 'top', colors: ['Negro'], url: 'https://horizonfit.com.ar/producto/top-dynamic-negro/' }] };
}

test('loads the audited catalog without turning unknown attributes into facts', () => {
  const state = baseState();
  semantic.ensureSemanticState(state, 'horizon-fit');
  const records = semantic.listSemanticProducts(state, 'horizon-fit');
  assert.ok(records.length >= 52);
  assert.ok(records.some((record) => record.source === 'semantic_audit'));
  const pending = records.flatMap((record) => Object.values(record.attributes)).filter((attribute) => attribute.status === 'unknown');
  assert.ok(pending.length > 0);
  assert.ok((state.semanticSynonyms || []).length > 0);
});

test('interprets preferences separately from catalog category', () => {
  const intent = semantic.interpretSemanticQuery('Busco una calza negra, apretadita, para entrenar');
  assert.equal(intent.category, 'calza');
  assert.equal(intent.preferences.fit, 'tight');
  assert.equal(intent.preferences.use, 'training');
  assert.equal(intent.color, 'negro');
});

test('ranking exposes evidence and pending attributes without inventing fit claims', () => {
  const state = baseState();
  semantic.ensureSemanticState(state, 'horizon-fit');
  const product = { id: 'fixture-top', name: 'Top Dynamic negro', category: 'top', colors: ['Negro'], price: 70000 };
  const [ranked] = semantic.rankSemanticProducts(state, [product], 'quiero algo apretadito', { tenantId: 'horizon-fit' });
  assert.equal(ranked.recommendation.pendingAttributes.includes('fit'), true);
  assert.equal(ranked.recommendation.evidence, null);
  assert.equal(ranked.price, 70000);
});

test('human correction is append-only and import accepts audit product ids', () => {
  const state = baseState();
  semantic.ensureSemanticState(state, 'horizon-fit');
  const target = semantic.listSemanticProducts(state, 'horizon-fit').find((record) => record.source === 'semantic_audit');
  const before = target.history.length;
  const result = semantic.importSemanticReviews(state, 'horizon-fit', [{ productId: target.productId, attribute: 'fit', decision: 'approved', correction: 'ajustado', evidence: ['human_checklist'] }], 'reviewer');
  assert.equal(result.count, 1);
  const updated = semantic.getSemanticProduct(state, target.id, 'horizon-fit');
  assert.equal(updated.attributes.fit.status, 'verified');
  assert.equal(updated.attributes.fit.value, 'ajustado');
  assert.equal(updated.history.length, before + 1);
  assert.equal(state.semanticReviews.at(-1).reviewer, 'reviewer');
});

test('semantic records remain tenant isolated and export preserves provenance', () => {
  const state = baseState();
  semantic.ensureSemanticState(state, 'horizon-fit');
  semantic.ensureSemanticState(state, 'other-tenant');
  assert.equal(semantic.listSemanticProducts(state, 'other-tenant').length, 0);
  const exported = semantic.exportSemanticCatalog(state, 'horizon-fit');
  assert.equal(exported.tenantId, 'horizon-fit');
  assert.ok(exported.records.every((record) => record.tenantId === 'horizon-fit'));
  assert.ok(exported.records.some((record) => record.source === 'semantic_audit' && record.attributes.category.evidence.length > 0));
});
