import { loadState, mutate, helpers } from '../store.js';

const WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 5;

export function orderAttemptDecision(attempts, scope, at = Date.now()) {
  const recent = attempts.filter((item) => item.tenantId === scope.tenantId && item.at > at - WINDOW_MS);
  const count = (field, value) => recent.filter((item) => item[field] === value).length;
  return count('contactId', scope.contactId) < MAX_ATTEMPTS && count('conversationId', scope.conversationId) < MAX_ATTEMPTS && recent.length < 100;
}

export function beginOrderLookup(scope) {
  if (!scope?.tenantId || !scope.contactId || !scope.conversationId) return false;
  return mutate((state) => {
    state.orderAccessAttempts ||= [];
    const at = Date.now();
    state.orderAccessAttempts = state.orderAccessAttempts.filter((item) => item.at > at - WINDOW_MS);
    if (!orderAttemptDecision(state.orderAccessAttempts, scope, at)) return false;
    state.orderAccessAttempts.push({ tenantId: scope.tenantId, contactId: scope.contactId, conversationId: scope.conversationId, at });
    return true;
  });
}

export function recordOrderAuthorization(scope, orderId) {
  mutate((state) => {
    state.orderAuthorizations ||= [];
    state.orderAuthorizations = state.orderAuthorizations.filter((item) => item.expiresAt > Date.now() && !(item.tenantId === scope.tenantId && item.conversationId === scope.conversationId));
    state.orderAuthorizations.push({ id: helpers.id('orderauth'), tenantId: scope.tenantId, contactId: scope.contactId, conversationId: scope.conversationId, orderId: String(orderId), expiresAt: Date.now() + WINDOW_MS });
    return null;
  });
}

export function clearOrderAuthorization(scope) {
  mutate((state) => {
    state.orderAuthorizations ||= [];
    state.orderAuthorizations = state.orderAuthorizations.filter((item) => !(item.tenantId === scope.tenantId && item.conversationId === scope.conversationId));
    return null;
  });
}
