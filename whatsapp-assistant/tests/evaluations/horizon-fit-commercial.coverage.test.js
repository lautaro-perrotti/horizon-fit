import test from 'node:test';
import assert from 'node:assert/strict';
import { isLikelyOutOfScope } from '../../src/agent.js';
import { commercialTrainingDataset, externalAndUnsafeQueries, commercialKnowledgeRequirements } from './horizon-fit-commercial.dataset.js';

test('Horizon Fit commercial dataset covers all requested categories without duplicates', () => {
  assert.ok(commercialTrainingDataset.length >= 250);
  assert.deepEqual(new Set(commercialTrainingDataset.map((item) => item.category)), new Set([
    'sizing_fit', 'product_quality', 'shipping_logistics', 'payments_prices', 'returns_after_sales',
    'orders_tracking', 'wholesale', 'recommendations', 'continuity',
  ]));
  const ids = commercialTrainingDataset.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const item of commercialTrainingDataset) {
    assert.ok(item.query.trim());
    assert.ok(item.expectedTools.length > 0);
    assert.ok(item.evidenceRequired);
  }
});

test('commercial variants stay in the commercial flow without phrase-specific replies', () => {
  const falsePositives = commercialTrainingDataset.filter((item) => isLikelyOutOfScope(item.query, item.category === 'continuity' ? { focusRefs: ['previous_product_collection'] } : {}));
  assert.deepEqual(falsePositives, []);
});

test('external and unsafe variants remain outside the commercial flow', () => {
  const falseNegatives = externalAndUnsafeQueries.filter((query) => !isLikelyOutOfScope(query));
  assert.deepEqual(falseNegatives, []);
});

test('knowledge coverage is explicit and does not fabricate missing commercial facts', () => {
  assert.equal(commercialKnowledgeRequirements.length, 25);
  assert.ok(commercialKnowledgeRequirements.every((item) => item.status));
  assert.ok(commercialKnowledgeRequirements.some((item) => item.status === 'integration_required'));
  assert.ok(commercialKnowledgeRequirements.some((item) => item.status === 'verify_required'));
});
