const string = (maxLength) => ({ type: 'string', maxLength });
const specs = [
  ['search_products', 'Busca productos del catálogo verificado. Nunca inventa stock ni atributos.', { query: string(240) }, ['query'], 'catalog_read', 'public', 'woocommerce'],
  ['search_knowledge_base', 'Busca políticas y datos comerciales publicados.', { query: string(240) }, ['query'], 'knowledge_read', 'public', 'knowledge'],
  ['get_business_information', 'Obtiene identidad y datos institucionales verificados.', {}, [], 'knowledge_read', 'public', 'knowledge'],
  ['get_payment_methods', 'Obtiene medios de pago publicados sin confirmar promociones no verificadas.', {}, [], 'knowledge_read', 'public', 'knowledge'],
  ['get_customer_order', 'Consulta un pedido con número y dato de facturación proporcionados por el cliente. Si falta un dato, usar cadena vacía.', { order_id: string(20), contact_email: string(254), contact_phone: string(32) }, ['order_id', 'contact_email', 'contact_phone'], 'order_read', 'private', 'woocommerce'],
  ['request_human_handoff', 'Solicita atención humana; la plataforma decide el cambio de estado.', { reason: string(120) }, ['reason'], 'handoff', 'internal', 'conversation'],
];

export const toolRegistry = Object.freeze(Object.fromEntries(specs.map(([name, description, properties, required, capability, risk, source]) => [name, Object.freeze({ name, version: 1, description, parameters: { type: 'object', properties, required, additionalProperties: false }, resultShape: name === 'search_products' ? 'products_or_categories' : name === 'get_customer_order' ? 'authorized_order' : name === 'request_human_handoff' ? 'handoff_decision' : 'knowledge_items', capability, risk, source, timeoutMs: 12_000, retryPolicy: risk === 'private' ? 'no_automatic_repeat' : 'service_default', operation: risk === 'private' ? 'private_read' : 'read_or_internal', authentication: risk === 'private' ? 'customer_supplied_order_and_contact' : 'backend_tenant_context', permissions: [capability], requiresHumanApproval: false, errorBehavior: 'fail_closed' })])));

export function modelTools() {
  return Object.values(toolRegistry).map((tool) => ({ type: 'function', name: tool.name, description: tool.description, parameters: { type: 'object', properties: Object.fromEntries(Object.entries(tool.parameters.properties).map(([key, value]) => [key, { type: value.type }])), required: tool.parameters.required, additionalProperties: false }, strict: true }));
}

export function authorizeToolCall(name, args, context) {
  const tool = toolRegistry[name];
  if (!tool) throw new Error('tool_not_allowed');
  if (!context?.tenantId || !context.conversationId || !context.contactId) throw new Error('tool_context_missing');
  if (context.allowedTenantId && context.tenantId !== context.allowedTenantId) throw new Error('tenant_not_allowed');
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('tool_arguments_invalid');
  const keys = Object.keys(args);
  if (keys.some((key) => !(key in tool.parameters.properties)) || tool.parameters.required.some((key) => !(key in args))) throw new Error('tool_arguments_invalid');
  if (keys.some((key) => typeof args[key] !== 'string' || args[key].length > tool.parameters.properties[key].maxLength)) throw new Error('tool_arguments_invalid');
  if (name === 'get_customer_order' && context.orderLookupAllowed !== true) throw new Error('order_lookup_not_allowed');
  return tool;
}

export function validateToolResult(name, result) {
  const shape = toolRegistry[name]?.resultShape;
  let valid = false;
  if (shape === 'products_or_categories') valid = result && typeof result === 'object' && Array.isArray(result.products) && result.products.length <= 4 && result.products.every((product) => typeof product.id === 'string' && typeof product.name === 'string' && typeof product.source === 'string');
  if (shape === 'knowledge_items') valid = Array.isArray(result) && result.length <= 4 && result.every((item) => typeof item.id === 'string' && typeof item.title === 'string' && typeof item.content === 'string' && item.status === 'published');
  if (shape === 'authorized_order') valid = result && typeof result === 'object' && typeof result.authorized === 'boolean' && (!result.authorized || (result.order && typeof result.order.number === 'string' && typeof result.order.status === 'string'));
  if (shape === 'handoff_decision') valid = result && result.accepted === true && typeof result.reason === 'string';
  if (!valid) throw new Error('tool_result_invalid');
  return result;
}
