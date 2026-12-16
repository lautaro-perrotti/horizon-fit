import assert from 'node:assert/strict';
import test from 'node:test';
import { evidenceFromTool } from '../src/core/evidence.js';
import { applyVerifiedSizeLinks, validateDraftResponse } from '../src/core/output-gateway.js';

const tenantId = 'horizon-fit';
const url = 'https://horizonfit.com.ar/producto/short-prueba/?utm_source=chat';
const otherUrl = 'https://horizonfit.com.ar/producto/otro-short/';
const productRefs = [{ id: '1', name: 'Short Prueba', url }, { id: '2', name: 'Otro Short', url: otherUrl }];
const reply = `Short Prueba: ${url}.\nOtro Short: ${otherUrl}`;
const evidence = evidenceFromTool({
  tenantId, tool: 'search_products',
  result: {
    products: [
      { ...productRefs[0], source: 'woocommerce_store_api', variants: [{ id: '11', size: 'S', isInStock: true, isPurchasable: true }] },
      { ...productRefs[1], source: 'woocommerce_store_api', variants: [{ id: '22', size: 'S', isInStock: false, isPurchasable: true }] },
    ],
  },
});

test('a size request links only the matching purchasable product and preserves existing query parameters', () => {
  for (const text of ['Quiero un short en s', '¿Tenés talle:S?', 'Busco un short talle S']) {
    const sized = applyVerifiedSizeLinks({ reply, productRefs, evidence, tenantId, text });
    assert.equal(sized.productRefs[0].url, url + '&talle=S');
    assert.equal(sized.productRefs[1].url, otherUrl);
    assert.ok(sized.reply.includes(url + '&talle=S.'));
    assert.equal(validateDraftResponse({ reply: sized.reply, evidence, tenantId }).ok, true);
  }
});

test('size links require current variant evidence in the same organization', () => {
  const sizedUrl = url + '&talle=S';
  const expiredEvidence = evidence.map((fact) => fact.field === 'stock' ? { ...fact, expiresAt: '2000-01-01' } : fact);
  assert.deepEqual(applyVerifiedSizeLinks({ reply, productRefs, evidence: expiredEvidence, tenantId, text: 'talle S' }), { reply, productRefs });
  assert.deepEqual(applyVerifiedSizeLinks({ reply, productRefs, evidence, tenantId: 'other', text: 'talle S' }), { reply, productRefs });
  assert.deepEqual(applyVerifiedSizeLinks({ reply, productRefs, evidence, tenantId, text: 'pasame el enlace' }), { reply, productRefs });
  for (const candidate of [sizedUrl + '&redirect=https://example.com', otherUrl + '?talle=S', url + '&talle=M']) {
    assert.ok(validateDraftResponse({ reply: candidate, evidence, tenantId }).reasons.includes('unverified_url'));
  }
  assert.ok(validateDraftResponse({ reply: sizedUrl, evidence: expiredEvidence, tenantId }).reasons.includes('unverified_url'));
});
