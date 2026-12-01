import { loadState } from '../src/store.js';

const messages = loadState().messages.filter((message) => message.source === 'assistant' && message.outputValidation && Number.isFinite(message.latencyMs));

function distribution(values) {
  const samples = values.filter(Number.isFinite).sort((a, b) => a - b);
  const at = (fraction) => samples[Math.ceil(samples.length * fraction) - 1];
  return { n: samples.length, p50: samples.length ? at(0.5) : null, p95: samples.length >= 20 ? at(0.95) : null, p99: samples.length >= 100 ? at(0.99) : null };
}

function category(message) {
  const names = new Set((message.toolCalls || []).filter((call) => call.status === 'completed').map((call) => call.name));
  if (names.has('get_customer_order')) return 'private';
  if (names.size > 1) return 'compound';
  if (names.has('search_products')) return 'catalog';
  if (names.size) return 'knowledge';
  return 'simple';
}

function summarize(sample) {
  return {
    processingMs: distribution(sample.map((message) => message.latencyMs)),
    providerMs: distribution(sample.map((message) => message.timings?.providerMs)),
    toolCallMs: distribution(sample.flatMap((message) => (message.toolCalls || []).map((call) => call.latencyMs))),
    validationMs: distribution(sample.map((message) => message.timings?.validationMs)),
    callsPerTurn: distribution(sample.map((message) => (message.toolCalls || []).filter((call) => call.status === 'completed').length)),
    inputTokens: sample.reduce((sum, message) => sum + (message.aiUsage?.inputTokens || 0), 0),
    outputTokens: sample.reduce((sum, message) => sum + (message.aiUsage?.outputTokens || 0), 0),
    direct: sample.filter((message) => !message.outputValidation.reasons?.length && !message.outputValidation.recovered).length,
    rejectedDrafts: sample.filter((message) => message.outputValidation.reasons?.length).length,
    recovered: sample.filter((message) => message.outputValidation.recovered).length,
    fallbackWithoutProduct: sample.filter((message) => message.outputValidation.reasons?.length && !message.outputValidation.recovered).length,
    technicalErrors: sample.filter((message) => message.technicalError).length,
  };
}

console.log(JSON.stringify({
  scope: 'persisted assistant turns with outputValidation and latencyMs; processing excludes channel delivery',
  firstAt: messages[0]?.createdAt || null,
  lastAt: messages.at(-1)?.createdAt || null,
  all: summarize(messages),
  categories: Object.fromEntries(['simple', 'catalog', 'compound', 'private', 'knowledge'].map((name) => [name, summarize(messages.filter((message) => category(message) === name))])),
}, null, 2));
