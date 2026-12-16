import { appendAutomationEvent } from './automations.js';

const now = () => new Date().toISOString();

export const COMMERCE_WORKFLOWS = [
  { id: 'A', name: 'Consulta comercial', description: 'Producto, preferencia, variantes, recomendación y captura de interés.' },
  { id: 'B', name: 'Comparación multitur­no', description: 'Mantiene referencias y preferencias durante varios turnos.' },
  { id: 'C', name: 'Cliente recurrente', description: 'Recupera el cliente y registra la nueva actividad.' },
  { id: 'D', name: 'Pedido', description: 'Usa únicamente pedidos fixture autorizados y datos respaldados.' },
  { id: 'E', name: 'Atención humana', description: 'Deriva, alerta, pausa y permite reactivación controlada.' },
  { id: 'F', name: 'Automatizaciones', description: 'Procesa un evento comercial con idempotencia.' },
  { id: 'G', name: 'Envíos', description: 'Calcula una cotización local a partir de reglas importadas.' },
];

const messages = {
  A: ['Busco una calza negra para entrenar, que quede apretadita, en talle M.', 'Qué opciones me recomendás?'],
  B: ['Quiero comparar dos opciones para entrenar.', 'Cuál conviene si busco un calce más ceñido?'],
  C: ['Hola, vuelvo por la consulta de la calza negra.'],
  D: ['Quiero consultar el estado de mi pedido.'],
  E: ['Quiero hablar con una persona del equipo.'],
  F: ['Necesito revisar una actualización de mi compra.'],
  G: ['Cuánto cuesta el envío a Buenos Aires?'],
};

export function workflowCatalog() { return COMMERCE_WORKFLOWS.map((item) => ({ ...item })); }

export async function runCommerceWorkflow({ state, tenantId = 'horizon-fit', workflowId, turn, shippingQuote, automationCycle, appendEvent } = {}) {
  const workflow = COMMERCE_WORKFLOWS.find((item) => item.id === workflowId);
  if (!workflow) throw new Error('commerce_workflow_not_found');
  const startedAt = Date.now();
  const sessionId = `workflow:${workflowId}:${Date.now()}`;
  const trace = [];
  const runTurn = async (text, index) => {
    const at = Date.now();
    const result = await turn({ text, channel: 'webchat', name: `Workflow ${workflowId}`, sessionId });
    trace.push({ step: index + 1, service: 'assistant', input: text, output: result.reply || '', conversationId: result.conversationId, tools: result.assistantMessage?.toolCalls || [], status: result.reply ? 'completed' : 'empty', durationMs: Date.now() - at });
    return result;
  };
  const results = [];
  for (const [index, text] of (messages[workflowId] || []).entries()) results.push(await runTurn(text, index));
  if (workflowId === 'G' && shippingQuote) {
    const quote = shippingQuote({ tenantId, province: 'Buenos Aires', subtotal: 120000 });
    trace.push({ step: trace.length + 1, service: 'shipping', input: { province: 'Buenos Aires', subtotal: 120000 }, output: quote, status: quote.status === 'unavailable' ? 'blocked' : 'completed', durationMs: 0 });
  }
  if (workflowId === 'F') {
    const event = appendEvent ? appendEvent('order.status_changed', { tenantId, orderId: 'fixture_order_1001', status: 'processing' }, { tenantId, entityType: 'order', entityId: 'fixture_order_1001', source: 'workflow', eventId: `workflow:${sessionId}:order.status_changed` }) : appendAutomationEvent(state, 'order.status_changed', { tenantId, orderId: 'fixture_order_1001', status: 'processing' }, { tenantId, entityType: 'order', entityId: 'fixture_order_1001', source: 'workflow', eventId: `workflow:${sessionId}:order.status_changed` });
    trace.push({ step: trace.length + 1, service: 'automation', input: event.type, output: { eventId: event.id }, status: 'completed', durationMs: 0 });
    if (automationCycle) { const executions = automationCycle(tenantId); trace.push({ step: trace.length + 1, service: 'automation', input: 'run cycle', output: executions, status: 'completed', durationMs: 0 }); }
  }
  return { id: sessionId, workflow: { ...workflow }, tenantId, status: trace.every((item) => item.status === 'completed') ? 'completed' : 'partial', startedAt: new Date(startedAt).toISOString(), completedAt: now(), durationMs: Date.now() - startedAt, trace, results, evidence: { localOnly: true, externalCalls: 0, messagesSent: 0 } };
}

export const testing = { workflowCatalog, runCommerceWorkflow };
