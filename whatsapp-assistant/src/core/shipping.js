const now = () => new Date().toISOString();

export const SHIPPING_STATUSES = ['active', 'inactive', 'expired'];

function normalize(value = '') {
  return String(value).toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
}

export function normalizeProvince(value = '') {
  const key = normalize(value);
  if (['caba', 'capital federal', 'ciudad autonoma de buenos aires', 'ciudad de buenos aires'].includes(key)) return 'Ciudad Autónoma de Buenos Aires';
  if (['buenos aires', 'provincia de buenos aires', 'pba'].includes(key)) return 'Buenos Aires';
  return String(value || '').trim();
}

export function ensureShippingState(state) {
  state.shippingRules ||= [];
  state.shippingImports ||= [];
  state.shippingQuotes ||= [];
  return state;
}

function validateRule(input, tenantId, source) {
  const amount = input.amount === null || input.amount === undefined || input.amount === '' ? null : Number(input.amount);
  if (amount !== null && (!Number.isFinite(amount) || amount < 0)) throw new Error('shipping_amount_invalid');
  const status = SHIPPING_STATUSES.includes(input.status) ? input.status : 'active';
  return {
    id: String(input.id || `shipping_rule_${tenantId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`), tenantId,
    province: normalizeProvince(input.province || ''), postalCodePattern: String(input.postalCodePattern || input.postal_code_pattern || '').trim(),
    zone: String(input.zone || '').trim(), method: String(input.method || 'Envío estándar').trim(), amount, currency: input.currency || 'ARS',
    freeThreshold: input.freeThreshold === '' || input.freeThreshold == null ? null : Number(input.freeThreshold),
    status, validFrom: input.validFrom || null, validUntil: input.validUntil || null, source: source || input.source || 'fixture', sourceVersion: input.sourceVersion || null, updatedAt: now(),
  };
}

export function importShippingRules(state, { tenantId = 'horizon-fit', rules = [], source = 'fixture', sourceVersion = null, replace = false } = {}) {
  ensureShippingState(state);
  if (!Array.isArray(rules)) throw new Error('shipping_rules_array_required');
  if (source === 'fixture' && rules.some((rule) => rule.production === true)) throw new Error('shipping_production_fixture_blocked');
  const imported = rules.map((rule) => validateRule(rule, tenantId, source));
  if (replace) state.shippingRules = state.shippingRules.filter((rule) => rule.tenantId !== tenantId);
  let created = 0; let updated = 0;
  for (const rule of imported) {
    const index = state.shippingRules.findIndex((item) => item.tenantId === tenantId && item.id === rule.id);
    if (index < 0) { state.shippingRules.push(rule); created += 1; } else { state.shippingRules[index] = { ...state.shippingRules[index], ...rule }; updated += 1; }
  }
  const record = { id: `shipping_import_${Date.now()}`, tenantId, source, sourceVersion, received: imported.length, created, updated, createdAt: now() };
  state.shippingImports.push(record);
  return record;
}

function matches(rule, { province, postalCode = '', zone = '', method = '' }) {
  if (rule.province && normalizeProvince(rule.province) !== normalizeProvince(province)) return false;
  if (rule.zone && normalize(rule.zone) !== normalize(zone)) return false;
  if (method && rule.method && normalize(rule.method) !== normalize(method)) return false;
  if (rule.postalCodePattern) {
    try { if (!(new RegExp(rule.postalCodePattern)).test(String(postalCode))) return false; } catch { return false; }
  }
  return true;
}

function isValid(rule, at) {
  const time = new Date(at || now()).getTime();
  return rule.status === 'active' && (!rule.validFrom || new Date(rule.validFrom).getTime() <= time) && (!rule.validUntil || new Date(rule.validUntil).getTime() >= time);
}

export function calculateShippingQuote(state, { tenantId = 'horizon-fit', subtotal = 0, province = '', postalCode = '', zone = '', method = '', at = now() } = {}) {
  ensureShippingState(state);
  const missing = [];
  if (!String(province).trim()) missing.push('province');
  if (missing.length) return { status: 'needs_input', missing, estimated: true, source: 'shipping_rules' };
  const candidates = state.shippingRules.filter((rule) => rule.tenantId === tenantId && isValid(rule, at) && matches(rule, { province, postalCode, zone, method }));
  if (!candidates.length) return { status: 'unavailable', reason: 'no_matching_rule', estimated: true, source: 'shipping_rules' };
  const sorted = candidates.sort((a, b) => (Number(Boolean(b.postalCodePattern)) - Number(Boolean(a.postalCodePattern))) || (Number(Boolean(b.zone)) - Number(Boolean(a.zone))) || String(a.id).localeCompare(String(b.id)));
  const top = sorted[0];
  const equallySpecific = sorted.filter((rule) => Boolean(rule.postalCodePattern) === Boolean(top.postalCodePattern) && Boolean(rule.zone) === Boolean(top.zone));
  if (equallySpecific.length > 1 && !postalCode && !zone) return { status: 'needs_input', missing: ['postalCode'], candidates: equallySpecific.map((rule) => ({ id: rule.id, province: rule.province, zone: rule.zone, method: rule.method })), estimated: true, source: 'shipping_rules' };
  const free = top.freeThreshold !== null && Number(subtotal) >= top.freeThreshold;
  const quote = { status: free ? 'free' : 'quoted', amount: free ? 0 : top.amount, currency: top.currency, province: normalizeProvince(province), method: top.method, ruleId: top.id, estimated: true, wooFinalRequired: true, source: 'shipping_rules', createdAt: now() };
  state.shippingQuotes.push({ id: `shipping_quote_${Date.now()}`, tenantId, ...quote });
  return quote;
}

export function shippingMetrics(state, tenantId = 'horizon-fit') {
  ensureShippingState(state);
  return { rules: state.shippingRules.filter((item) => item.tenantId === tenantId).length, activeRules: state.shippingRules.filter((item) => item.tenantId === tenantId && item.status === 'active').length, imports: state.shippingImports.filter((item) => item.tenantId === tenantId).length, quotes: state.shippingQuotes.filter((item) => item.tenantId === tenantId).length };
}

export const testing = { normalizeProvince, ensureShippingState, importShippingRules, calculateShippingQuote, shippingMetrics };
