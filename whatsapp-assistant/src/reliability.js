const TRANSIENT_KINDS = new Set(['rate_limit', 'upstream', 'timeout', 'dns', 'connection']);
const PERMANENT_KINDS = new Set(['authentication', 'permission', 'recipient', 'validation']);

export const MAX_ATTEMPTS = 3;

const clean = (value) => String(value ?? '').replace(/Bearer\s+[A-Za-z0-9._~-]+/gi, 'Bearer [redacted]').replace(/(sk-[A-Za-z0-9_-]{8,}|EA[A-Za-z0-9_-]{12,})/g, '[redacted]');

function causeDetails(cause) {
  if (!cause) return null;
  return { name: cause.name || null, code: cause.code || null, message: clean(cause.message || String(cause)) };
}

export function classifyExternalError(error, { service = 'unknown', durationMs = null } = {}) {
  const status = Number(error?.status || error?.statusCode || error?.response?.status || 0) || null;
  const code = error?.code || error?.cause?.code || error?.meta?.code || null;
  const message = clean(error?.message || 'Error externo');
  const lower = message.toLowerCase();
  const graphCode = Number(error?.meta?.code || 0) || null;
  let kind = 'unknown';

  if ([401, 403].includes(status) || graphCode === 190 || graphCode === 10 || graphCode === 200 || /invalid token|access token|authentication|permission|forbidden|unauthorized/.test(lower)) kind = status === 403 || graphCode === 10 || graphCode === 200 || /permission|forbidden/.test(lower) ? 'permission' : 'authentication';
  else if ([131030, 131026, 131047, 131062].includes(graphCode) || /recipient|not a valid whatsapp|blocked|outside the allowed/.test(lower)) kind = 'recipient';
  else if (error?.name === 'AbortError' || code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT' || /timeout|timed out|aborted/.test(lower)) kind = 'timeout';
  else if (['ENOTFOUND', 'EAI_AGAIN', 'ENODATA', 'ESERVFAIL'].includes(code) || /getaddrinfo|dns|enotfound|eai_again/.test(lower)) kind = 'dns';
  else if (['ECONNREFUSED', 'ECONNRESET', 'ECONNABORTED', 'EPIPE', 'UND_ERR_SOCKET'].includes(code) || /fetch failed|socket|connection|network/.test(lower)) kind = 'connection';
  else if (status === 429 || /rate limit|too many requests/.test(lower)) kind = 'rate_limit';
  else if (status >= 500) kind = 'upstream';
  else if (status >= 400) kind = 'validation';

  const retryable = TRANSIENT_KINDS.has(kind);
  const ambiguous = service === 'graph' && ['timeout', 'dns', 'connection', 'upstream'].includes(kind);
  return {
    service,
    kind,
    code: code || null,
    status,
    message,
    cause: causeDetails(error?.cause),
    durationMs: Number.isFinite(durationMs) ? durationMs : null,
    retryable,
    permanent: PERMANENT_KINDS.has(kind),
    ambiguous,
    safeToRetry: retryable && !ambiguous,
    at: new Date().toISOString(),
  };
}

export function technicalFailureState({ explicitHumanIntent = false, diagnostics = null } = {}) {
  return { shouldHandoff: Boolean(explicitHumanIntent), preserveAssistant: !explicitHumanIntent, technicalError: diagnostics };
}

export async function withRetry(operation, { service = 'unknown', maxAttempts = MAX_ATTEMPTS, baseDelayMs = 350, logger = console, safeToRetry = true, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), operationName = 'request' } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const started = Date.now();
    try {
      return await operation({ attempt, maxAttempts });
    } catch (error) {
      lastError = error;
      const diagnostics = classifyExternalError(error, { service, durationMs: Date.now() - started });
      const canRetry = attempt < maxAttempts && diagnostics.retryable && safeToRetry && (diagnostics.safeToRetry || diagnostics.kind === 'rate_limit');
      const enriched = Object.assign(error, { diagnostics, attempts: attempt });
      logger.error?.(JSON.stringify({ event: 'external_request_error', operation: operationName, attempt, maxAttempts, ...diagnostics }));
      if (!canRetry) throw enriched;
      await sleep(baseDelayMs * (2 ** (attempt - 1)));
    }
  }
  throw lastError;
}

export function nextRetryAt(attempt, now = Date.now(), baseDelayMs = 350) {
  return new Date(now + baseDelayMs * (2 ** Math.max(0, attempt - 1))).toISOString();
}

export const testing = { clean, causeDetails };
