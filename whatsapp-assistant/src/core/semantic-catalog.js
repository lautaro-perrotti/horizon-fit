import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { catalogColor, catalogFamily, garmentCategory, normalizeCommercial, parseCommercialIntent } from './commercial-intent.js';

export const SEMANTIC_ATTRIBUTES = ['productType', 'category', 'family', 'fit', 'silhouette', 'length', 'coverage', 'elasticity', 'compression', 'materials', 'composition', 'design', 'visualFeatures', 'functionalFeatures', 'use', 'sizeTable', 'colors', 'variants', 'equivalents', 'related', 'differences'];
export const SEMANTIC_STATUSES = ['verified', 'declared', 'visual_observation', 'inferred', 'unknown', 'rejected'];

const now = () => new Date().toISOString();
const makeId = (prefix) => `${prefix}_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
const auditDir = path.resolve(config.root, '../output/catalog-semantic-audit-2026-12-11');
const semanticFile = path.join(auditDir, 'semantic_catalog.json');
const taxonomyFile = path.join(auditDir, 'semantic_taxonomy.json');
let auditCache;

const statusMap = { catalog_declared: 'declared', visual_observed: 'visual_observation', human_verified: 'verified', candidate: 'inferred' };
const preferenceAliases = {
  fit: { tight: ['ajustado', 'ajustada', 'ceñido', 'ceñida', 'apretadito', 'apretadita', 'al cuerpo', 'bien pegado', 'pegadito'], loose: ['holgado', 'holgada', 'suelto', 'suelta', 'amplio', 'amplia'], regular: ['regular', 'recto'] },
  length: { short: ['corto', 'corta', 'biker'], long: ['largo', 'larga', 'mayor cobertura'] },
  comfort: { comfortable: ['cómodo', 'cómoda', 'comodidad'] },
  use: { training: ['entrenar', 'entrenamiento', 'gimnasio'], running: ['running', 'correr'], yoga: ['yoga'], everyday: ['uso diario', 'urbano', 'casual'] },
  compression: { requested: ['compresión', 'compresivo', 'que comprima', 'sujete fuerte'] },
  elasticity: { requested: ['elástico', 'elástica', 'stretch', 'que ceda'] },
  opacity: { requested: ['opaco', 'opaca', 'no transparente', 'que no trasluzca'] },
  breathability: { requested: ['respirable', 'transpirable', 'que no dé calor'] },
};

function clone(value) { return JSON.parse(JSON.stringify(value)); }
function readJson(file) { try { return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null; } catch { return null; } }

function auditData() {
  if (auditCache !== undefined) return auditCache;
  auditCache = { catalog: readJson(semanticFile), taxonomy: readJson(taxonomyFile) };
  return auditCache;
}

function normalizeAttribute(attribute = {}, fallbackStatus = 'unknown') {
  const status = statusMap[attribute.status] || attribute.status || fallbackStatus;
  return { value: attribute.value ?? null, rawValue: attribute.rawValue ?? attribute.value ?? null, source: attribute.source || 'semantic_audit', evidence: Array.isArray(attribute.evidence) ? attribute.evidence : [], status: SEMANTIC_STATUSES.includes(status) ? status : 'unknown', updatedAt: attribute.updatedAt || now(), reviewedBy: attribute.reviewedBy || null };
}

function emptyAttributes() { return Object.fromEntries(SEMANTIC_ATTRIBUTES.map((key) => [key, normalizeAttribute()])); }

function auditRecordToSemantic(record, tenantId) {
  const attributes = emptyAttributes();
  for (const [key, value] of Object.entries(record.semantic_attributes || {})) if (attributes[key]) attributes[key] = normalizeAttribute(value);
  attributes.productType = normalizeAttribute({ value: record.category, rawValue: record.category, evidence: record.classification_evidence, status: 'declared' });
  attributes.category = normalizeAttribute({ value: record.category, rawValue: record.category, evidence: record.classification_evidence, status: 'declared' });
  attributes.family = normalizeAttribute({ value: record.family, rawValue: record.family, evidence: record.classification_evidence, status: 'declared' });
  attributes.variants = normalizeAttribute({ value: record.variant_refs || [], rawValue: record.variant_refs || [], evidence: ['semantic_catalog.variant_refs'], status: 'declared' });
  attributes.equivalents = normalizeAttribute({ value: record.related_model_ids || [], rawValue: record.related_model_ids || [], evidence: ['semantic_catalog.related_model_ids'], status: 'inferred' });
  return {
    id: `semantic_${tenantId}_${record.product_id}`, tenantId, productId: String(record.product_id), auditProductId: Number(record.product_id), sku: record.sku || null, name: record.name, slug: record.canonical_url?.split('/').filter(Boolean).at(-1) || null, category: record.category || null, family: record.family || null, familyKey: record.family_key || null, canonicalUrl: record.canonical_url || null, attributes,
    visualObservation: record.visual_observation || null, qualityFlags: record.quality_flags || [], relatedProductIds: record.related_model_ids || [], variantRefs: record.variant_refs || [], reviewStatus: record.review_status || 'pending', source: 'semantic_audit', sourceVersion: auditData().catalog?.snapshot_at || null, sourceModifiedAt: record.source_modified_at || null, createdAt: now(), updatedAt: now(), history: [],
  };
}

function localProductToSemantic(product, tenantId) {
  const category = garmentCategory(product.category || product.name) || product.category || null;
  const color = catalogColor(product.name) || product.colors?.map(catalogColor).find(Boolean) || null;
  const attributes = emptyAttributes();
  attributes.productType = normalizeAttribute({ value: category, rawValue: product.category, evidence: [product.source || 'state.products'], status: 'declared' });
  attributes.category = attributes.productType;
  attributes.family = normalizeAttribute({ value: catalogFamily(product.name), rawValue: catalogFamily(product.name), evidence: ['product.name'], status: catalogFamily(product.name) ? 'declared' : 'unknown' });
  attributes.colors = normalizeAttribute({ value: color ? [color] : product.colors || [], rawValue: product.colors || [], evidence: ['product.name', 'product.colors'], status: color || product.colors?.length ? 'declared' : 'unknown' });
  attributes.sizeTable = normalizeAttribute({ value: product.sizeTable || null, rawValue: product.sizeTable || null, evidence: product.sizeTable ? ['product.sizeTable'] : [], status: product.sizeTable ? 'declared' : 'unknown' });
  return { id: `semantic_${tenantId}_${product.id}`, tenantId, productId: String(product.id), auditProductId: null, sku: product.sku || null, name: product.name, slug: product.slug || null, category, family: catalogFamily(product.name), familyKey: null, canonicalUrl: product.url || null, attributes, visualObservation: null, qualityFlags: [], relatedProductIds: [], variantRefs: [], reviewStatus: 'pending', source: 'local_products', sourceVersion: null, sourceModifiedAt: null, createdAt: now(), updatedAt: now(), history: [] };
}

export function ensureSemanticState(state, tenantId = null) {
  state.products ||= [];
  state.semanticCatalog ||= [];
  state.semanticReviews ||= [];
  state.semanticSynonyms ||= [];
  state.semanticEvents ||= [];
  const tenants = tenantId ? [tenantId] : [...new Set([...(state.tenants || []).map((item) => item.id), ...state.products.map((item) => item.tenantId), 'horizon-fit'])];
  const audit = auditData().catalog;
  for (const currentTenant of tenants) {
    if (currentTenant === 'horizon-fit' && audit?.records?.length && !state.semanticCatalog.some((item) => item.tenantId === currentTenant && item.source === 'semantic_audit')) {
      for (const record of audit.records) state.semanticCatalog.push(auditRecordToSemantic(record, currentTenant));
    }
    for (const product of state.products.filter((item) => item.tenantId === currentTenant)) if (!state.semanticCatalog.some((item) => item.tenantId === currentTenant && item.productId === String(product.id))) state.semanticCatalog.push(localProductToSemantic(product, currentTenant));
  }
  for (const item of state.semanticCatalog) {
    item.attributes ||= emptyAttributes();
    for (const key of SEMANTIC_ATTRIBUTES) item.attributes[key] = normalizeAttribute(item.attributes[key] || {});
    item.history ||= [];
    item.updatedAt ||= item.createdAt || now();
  }
  if (!state.semanticSynonyms.length) {
    const taxonomy = auditData().taxonomy?.taxonomy || {};
    for (const [attribute, groups] of Object.entries(taxonomy)) for (const [normalizedValue, values] of Object.entries(groups || {})) if (Array.isArray(values)) state.semanticSynonyms.push({ id: makeId('synonym'), tenantId: tenantId || 'horizon-fit', attribute, normalizedValue, terms: values, source: 'semantic_taxonomy', status: 'active', createdAt: now(), updatedAt: now() });
    for (const [attribute, groups] of Object.entries(preferenceAliases)) for (const [normalizedValue, values] of Object.entries(groups)) if (!state.semanticSynonyms.some((item) => item.attribute === attribute && item.normalizedValue === normalizedValue)) state.semanticSynonyms.push({ id: makeId('synonym'), tenantId: tenantId || 'horizon-fit', attribute, normalizedValue, terms: values, source: 'semantic_taxonomy', status: 'active', createdAt: now(), updatedAt: now() });
  }
  return state;
}

export function getSemanticProduct(state, id, tenantId) { ensureSemanticState(state, tenantId); return state.semanticCatalog.find((item) => item.tenantId === tenantId && (item.id === id || item.productId === String(id) || String(item.auditProductId) === String(id))) || null; }

export function listSemanticProducts(state, tenantId, filters = {}) {
  ensureSemanticState(state, tenantId);
  const query = normalizeCommercial(filters.search || '');
  return state.semanticCatalog.filter((item) => item.tenantId === tenantId).filter((item) => (!query || normalizeCommercial(`${item.name} ${item.sku || ''} ${item.family || ''} ${item.category || ''}`).includes(query))).filter((item) => (!filters.category || item.category === filters.category)).filter((item) => (!filters.family || item.family === filters.family)).filter((item) => (!filters.status || Object.values(item.attributes || {}).some((attribute) => attribute.status === filters.status))).sort((a, b) => String(a.family || '').localeCompare(String(b.family || '')) || String(a.name).localeCompare(String(b.name)));
}

function normalizeReviewDecision(decision) { return decision === 'approved' ? 'verified' : decision === 'rejected' ? 'rejected' : decision === 'corrected' ? 'verified' : null; }

export function updateSemanticAttribute(state, semanticId, attribute, input = {}, actor = 'dashboard') {
  const item = state.semanticCatalog.find((record) => record.tenantId === input.tenantId && (record.id === semanticId || record.productId === String(semanticId) || String(record.auditProductId) === String(semanticId)));
  if (!item || !SEMANTIC_ATTRIBUTES.includes(attribute)) return null;
  const previous = clone(item.attributes[attribute] || normalizeAttribute());
  const status = input.status && SEMANTIC_STATUSES.includes(input.status) ? input.status : previous.status;
  const next = normalizeAttribute({ value: input.value ?? previous.value, rawValue: input.rawValue ?? input.value ?? previous.rawValue, source: input.source || 'human_review', evidence: input.evidence || previous.evidence, status, reviewedBy: input.reviewedBy || actor, updatedAt: now() });
  if (JSON.stringify({ value: previous.value, rawValue: previous.rawValue, evidence: previous.evidence, status: previous.status }) === JSON.stringify({ value: next.value, rawValue: next.rawValue, evidence: next.evidence, status: next.status })) return item;
  item.attributes[attribute] = next;
  item.history.push({ id: makeId('semantic_change'), attribute, previous, next: clone(next), actor, createdAt: now() });
  item.updatedAt = now();
  state.semanticReviews.push({ id: makeId('review'), tenantId: item.tenantId, semanticId: item.id, productId: item.productId, attribute, decision: status === 'verified' ? 'approved' : status === 'rejected' ? 'rejected' : 'corrected', correction: next.value, evidence: next.evidence, reviewer: actor, reviewedAt: now() });
  return item;
}

export function importSemanticReviews(state, tenantId, reviews = [], actor = 'dashboard') {
  ensureSemanticState(state, tenantId);
  const applied = [];
  for (const review of reviews.slice(0, 500)) {
    const status = normalizeReviewDecision(review.decision);
    const result = updateSemanticAttribute(state, review.semanticId || review.productId, review.attribute, { ...review, value: review.value ?? review.correction, tenantId, status, reviewedBy: review.reviewer || actor }, review.reviewer || actor);
    if (result) applied.push(result.id);
  }
  return { applied: [...new Set(applied)], count: [...new Set(applied)].length };
}

export function upsertSemanticSynonym(state, input = {}) {
  ensureSemanticState(state, input.tenantId);
  const terms = [...new Set((Array.isArray(input.terms) ? input.terms : String(input.terms || '').split(',')).map((term) => normalizeCommercial(term)).filter(Boolean))];
  if (!input.attribute || !input.normalizedValue || !terms.length) throw new Error('semantic_synonym_invalid');
  const existing = state.semanticSynonyms.find((item) => item.id === input.id && item.tenantId === input.tenantId);
  if (existing) { existing.attribute = input.attribute; existing.normalizedValue = normalizeCommercial(input.normalizedValue); existing.terms = terms; existing.status = input.status === 'inactive' ? 'inactive' : 'active'; existing.updatedAt = now(); return existing; }
  const synonym = { id: makeId('synonym'), tenantId: input.tenantId, attribute: String(input.attribute).slice(0, 80), normalizedValue: normalizeCommercial(input.normalizedValue), terms, source: 'human_review', status: 'active', createdAt: now(), updatedAt: now() };
  state.semanticSynonyms.push(synonym); return synonym;
}

export function semanticMetrics(state, tenantId) {
  const records = listSemanticProducts(state, tenantId);
  const counts = Object.fromEntries(SEMANTIC_ATTRIBUTES.map((attribute) => [attribute, { verified: 0, declared: 0, visual_observation: 0, inferred: 0, unknown: 0, rejected: 0 }]));
  for (const record of records) for (const [attribute, value] of Object.entries(record.attributes || {})) if (counts[attribute]) counts[attribute][value.status] = (counts[attribute][value.status] || 0) + 1;
  const total = records.length * SEMANTIC_ATTRIBUTES.length;
  const known = Object.values(counts).reduce((sum, item) => sum + item.verified + item.declared, 0);
  return { products: records.length, families: new Set(records.map((item) => item.family).filter(Boolean)).size, attributes: SEMANTIC_ATTRIBUTES.length, knownAttributes: known, coveragePercent: total ? Math.round((known / total) * 1000) / 10 : 0, pendingReview: records.filter((item) => item.reviewStatus === 'pending').length, byAttribute: counts, source: auditData().catalog ? 'semantic_audit + local_catalog' : 'local_catalog' };
}

export function interpretSemanticQuery(text, history = []) {
  const normalized = normalizeCommercial(text);
  const intent = parseCommercialIntent(text);
  const preferences = { ...(intent.preferences || {}) };
  for (const [attribute, groups] of Object.entries(preferenceAliases)) for (const [value, terms] of Object.entries(groups)) if (terms.some((term) => normalized.includes(normalizeCommercial(term)))) preferences[attribute] = value;
  return { ...intent, objective: { category: intent.category, family: intent.family, color: intent.color, size: intent.size, priceMax: intent.priceMax }, preferences, references: history.filter((item) => item.direction === 'outbound' && item.productRefs?.length).at(-1)?.productRefs || [], normalizedText: normalized };
}

function attributeMatches(attribute, wanted) {
  if (!attribute || attribute.status === 'unknown' || attribute.status === 'rejected') return null;
  const values = Array.isArray(attribute.value) ? attribute.value : [attribute.value];
  return values.some((value) => normalizeCommercial(JSON.stringify(value)).includes(normalizeCommercial(wanted))) ? true : false;
}

export function rankSemanticProducts(state, products = [], query = '', { intent = null, limit = 4, tenantId = config.tenantId } = {}) {
  ensureSemanticState(state, tenantId);
  const parsed = intent || interpretSemanticQuery(query);
  const records = new Map(state.semanticCatalog.filter((item) => item.tenantId === tenantId).map((item) => [String(item.productId), item]));
  return products.map((product, index) => {
    const record = records.get(String(product.id));
    const attributes = record?.attributes || {};
    let score = Number(product.score || 0) + (products.length - index) / 100;
    const reasons = [];
    const pending = [];
    if (parsed.family && record?.family === parsed.family) { score += 20; reasons.push('misma familia'); }
    if (parsed.category && (record?.category === parsed.category || product.garmentType === parsed.category)) { score += 30; reasons.push('categoría coincidente'); }
    if (parsed.color && (product.colors || []).some((color) => catalogColor(color) === parsed.color)) { score += 15; reasons.push('color coincidente'); }
    for (const [key, wanted] of Object.entries(parsed.preferences || {})) {
      const attribute = attributes[key] || attributes.fit;
      const matched = attributeMatches(attribute, wanted);
      if (matched === true) { score += 12; reasons.push(`${key} respaldado`); }
      else if (matched === null) pending.push(key);
    }
    if (parsed.size && product.selectedVariant?.size === parsed.size) { score += 25; reasons.push('variante disponible'); }
    if (parsed.priceMax != null && Number(product.selectedVariant?.price ?? product.price) <= parsed.priceMax) { score += 10; reasons.push('dentro del presupuesto'); }
    return { ...product, semanticRecordId: record?.id || null, semanticScore: Math.round(score * 100) / 100, recommendation: { reasons, pendingAttributes: pending, evidence: reasons.length ? record?.source || 'catalog' : null, equivalent: false } };
  }).sort((a, b) => b.semanticScore - a.semanticScore).slice(0, limit);
}

export function compareSemanticProducts(state, products = [], query = '', options = {}) {
  const ranked = rankSemanticProducts(state, products, query, options);
  const sameFamily = ranked.length > 1 && ranked.every((item) => item.family && item.family === ranked[0].family);
  return { products: ranked, sameFamily, differences: sameFamily ? ['color', 'availability', 'price'].filter((field) => new Set(ranked.map((item) => field === 'color' ? catalogColor(item.selectedVariant?.color || item.colors?.[0]) : item[field])).size > 1) : [], limitations: ranked.flatMap((item) => item.recommendation?.pendingAttributes || []) };
}

export function exportSemanticCatalog(state, tenantId) { return { schemaVersion: 1, exportedAt: now(), tenantId, records: listSemanticProducts(state, tenantId), synonyms: (state.semanticSynonyms || []).filter((item) => item.tenantId === tenantId), reviews: (state.semanticReviews || []).filter((item) => item.tenantId === tenantId) }; }

export const testing = { ensureSemanticState, getSemanticProduct, listSemanticProducts, updateSemanticAttribute, importSemanticReviews, upsertSemanticSynonym, semanticMetrics, interpretSemanticQuery, rankSemanticProducts, compareSemanticProducts, exportSemanticCatalog, SEMANTIC_ATTRIBUTES, SEMANTIC_STATUSES };
