import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { broadcastRealtime } from './realtime.js';
import { isWhatsAppBsuid, normalizeWhatsAppPhone } from './channels/whatsapp-identifiers.js';
import { defaultBehaviorSettings, horizonFitStyle } from './conversation-style.js';
import { normalizeConversationState } from './core/conversation-state.js';
import { normalizeCustomerState } from './core/crm.js';
import { normalizeOpportunityState } from './core/opportunities.js';
import { ensureAutomationState } from './core/automations.js';
import { ensureSemanticState } from './core/semantic-catalog.js';
import { ensureWooSyncState } from './integrations/woocommerce-sync.js';
import { ensureShippingState } from './core/shipping.js';

const ROOT = path.resolve(process.cwd());
const DATA_DIR = path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'horizon-fit.json');

const now = () => new Date().toISOString();
const id = (prefix) => `${prefix}_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
const COMMERCIAL_KNOWLEDGE_VERSION = '2026-12-02-experience-v1';
const paymentKnowledge = 'La tienda ofrece tarjetas mediante Payway o Mercado Pago. Informa 3 y 6 cuotas sin interés, sujetas a tarjeta, banco y medio habilitado. Todos los productos tienen 10% de descuento pagando mediante transferencia bancaria. El descuento se calcula sobre el precio vigente del producto y no se extiende automáticamente al efectivo, otros medios ni costos de envío. Las opciones e importes finales se confirman en el checkout: https://horizonfit.com.ar/medios-de-pago/.';
const transferDiscountKnowledge = 'Todos los productos de Horizon Fit tienen 10% de descuento pagando mediante transferencia bancaria. Para calcular el importe final, se aplica el 10% de descuento al precio vigente del producto. No se extiende automáticamente al efectivo, otros medios ni costos de envío.';
const storePresenceKnowledge = 'Horizon Fit funciona de manera online. No contamos con local físico, tienda física ni showroom. Todos los productos se pueden consultar y comprar en https://horizonfit.com.ar/. La información sobre puntos de retiro o modalidades de entrega se consulta por separado.';
const changesKnowledge = 'Podés solicitar cambios dentro de los 6 meses de la compra. Para devoluciones, podés solicitarlas dentro de los 15 días de la recepción. Para iniciar una solicitud, escribinos con tu número de pedido, la prenda que elegiste y el motivo. Si recibiste un producto distinto o con una falla, adjuntá fotos de la prenda para que podamos revisarlo. En una reposición por falla no se cobra un nuevo envío. En un cambio de talle sí se cobra el envío correspondiente. Ver condiciones: https://horizonfit.com.ar/cambios-y-devoluciones/.';

const seed = () => ({
  version: 1,
  tenants: [{
    id: 'horizon-fit',
    name: 'Horizon Fit',
    slug: 'horizon-fit',
    status: 'active',
    createdAt: now(),
  }],
  settings: {
    'horizon-fit': {
      assistantName: 'Horizon Fit',
      ...horizonFitStyle,
      ...defaultBehaviorSettings,
      model: 'mock / gpt-5-mini',
      businessHours: 'Lun a vie · 09:00 a 18:00',
      handoffRules: 'Derivar si pide una persona, reclama por un pedido o la respuesta no está respaldada por la base.',
      debounceMs: 750,
      showTypingIndicator: true,
      updatedAt: now(),
    },
  },
  contacts: [
    { id: 'contact_sofia', tenantId: 'horizon-fit', waId: 'demo-sofia', name: 'Sofía Martínez', phone: null, createdAt: now(), lastInteractionAt: now(), tags: ['interés alto'] },
    { id: 'contact_mateo', tenantId: 'horizon-fit', waId: 'demo-mateo', name: 'Mateo Ríos', phone: null, createdAt: now(), lastInteractionAt: new Date(Date.now() - 1000 * 60 * 42).toISOString(), tags: ['nuevo'] },
    { id: 'contact_valen', tenantId: 'horizon-fit', waId: 'demo-valentina', name: 'Valentina C.', phone: null, createdAt: now(), lastInteractionAt: new Date(Date.now() - 1000 * 60 * 60 * 3).toISOString(), tags: ['talles'] },
  ],
  conversations: [
    { id: 'conv_sofia', tenantId: 'horizon-fit', contactId: 'contact_sofia', status: 'open', assistantEnabled: true, humanState: 'assistant', unread: 2, summary: 'Busca un conjunto bordó para entrenar. Consultó por talles y pagos.', updatedAt: now() },
    { id: 'conv_mateo', tenantId: 'horizon-fit', contactId: 'contact_mateo', status: 'open', assistantEnabled: false, humanState: 'human', unread: 1, summary: 'Pidió seguimiento de un pedido. Espera respuesta del equipo.', updatedAt: new Date(Date.now() - 1000 * 60 * 42).toISOString() },
    { id: 'conv_valen', tenantId: 'horizon-fit', contactId: 'contact_valen', status: 'pending', assistantEnabled: true, humanState: 'assistant', unread: 0, summary: 'Está comparando calzas y consultó disponibilidad de talles.', updatedAt: new Date(Date.now() - 1000 * 60 * 60 * 3).toISOString() },
  ],
  messages: [
    { id: 'msg_1', tenantId: 'horizon-fit', conversationId: 'conv_sofia', direction: 'inbound', channel: 'whatsapp', type: 'text', text: 'Hola! Estoy buscando un conjunto bordó para entrenar, ¿qué talles tienen?', status: 'received', createdAt: new Date(Date.now() - 1000 * 60 * 8).toISOString() },
    { id: 'msg_2', tenantId: 'horizon-fit', conversationId: 'conv_sofia', direction: 'outbound', channel: 'whatsapp', type: 'text', text: '¡Hola, Sofía! Tenemos opciones bordó en la línea de conjuntos. Para orientarte bien, ¿qué talle usás habitualmente?', status: 'read', createdAt: new Date(Date.now() - 1000 * 60 * 7).toISOString() },
    { id: 'msg_3', tenantId: 'horizon-fit', conversationId: 'conv_sofia', direction: 'inbound', channel: 'whatsapp', type: 'text', text: 'M, y si se puede pagar en cuotas mejor 😊', status: 'received', createdAt: new Date(Date.now() - 1000 * 60 * 6).toISOString() },
    { id: 'msg_4', tenantId: 'horizon-fit', conversationId: 'conv_sofia', direction: 'outbound', channel: 'whatsapp', type: 'text', text: 'Perfecto. La tienda ofrece Mercado Pago y también transferencia. Te paso dos opciones bordó de la colección y, si querés, revisamos el stock exacto del talle M antes de comprar.', status: 'read', createdAt: new Date(Date.now() - 1000 * 60 * 5).toISOString(), toolCalls: [{ name: 'search_products', status: 'completed' }, { name: 'get_payment_methods', status: 'completed' }] },
    { id: 'msg_5', tenantId: 'horizon-fit', conversationId: 'conv_mateo', direction: 'inbound', channel: 'whatsapp', type: 'text', text: 'Buenas, quería saber si ya despacharon mi pedido.', status: 'received', createdAt: new Date(Date.now() - 1000 * 60 * 43).toISOString() },
    { id: 'msg_6', tenantId: 'horizon-fit', conversationId: 'conv_mateo', direction: 'outbound', channel: 'whatsapp', type: 'text', text: 'Hola, Mateo. Tomo el caso para que lo revise una persona del equipo. Te respondemos por acá apenas tengamos el estado.', status: 'read', createdAt: new Date(Date.now() - 1000 * 60 * 42).toISOString() },
    { id: 'msg_7', tenantId: 'horizon-fit', conversationId: 'conv_valen', direction: 'inbound', channel: 'whatsapp', type: 'text', text: '¿La calza negra tiene talle L?', status: 'received', createdAt: new Date(Date.now() - 1000 * 60 * 60 * 3).toISOString() },
  ],
  products: [
    { id: 'prod_calsa', tenantId: 'horizon-fit', name: 'Calsa rejilla blanca', slug: 'calsa-rejilla-blanca', category: 'Activewear', price: 1500, currency: 'ARS', stockStatus: 'consultar', sizes: ['S', 'M', 'L'], description: 'Prenda de activewear de la colección Horizon Fit.', source: 'featured-products.json · snapshot local', url: 'https://horizonfit.com.ar/producto/calsa-rejilla-blanca/' },
    { id: 'prod_top_bordo', tenantId: 'horizon-fit', name: 'Top falda Bordó', slug: 'top-falda-bordo', category: 'Conjuntos', price: 1500, currency: 'ARS', stockStatus: 'consultar', sizes: ['S', 'M', 'L'], description: 'Top bordó para combinar dentro de la colección de conjuntos.', source: 'featured-products.json · snapshot local', url: 'https://horizonfit.com.ar/producto/top-falda-bordo/' },
    { id: 'prod_falda_bordo', tenantId: 'horizon-fit', name: 'Falda conjunto bordó', slug: 'falda-conjunto-falda-bordo', category: 'Conjuntos', price: 1500, currency: 'ARS', stockStatus: 'consultar', sizes: ['S', 'M', 'L'], description: 'Falda bordó para completar un conjunto.', source: 'featured-products.json · snapshot local', url: 'https://horizonfit.com.ar/producto/falda-conjunto-falda-bordo/' },
    { id: 'prod_falda_negro', tenantId: 'horizon-fit', name: 'Falda conjunto negro', slug: 'falda-conjunto-falda-negro', category: 'Conjuntos', price: 1500, currency: 'ARS', stockStatus: 'consultar', sizes: ['S', 'M', 'L'], description: 'Falda negra para combinar con tops de la colección.', source: 'featured-products.json · snapshot local', url: 'https://horizonfit.com.ar/producto/falda-conjunto-falda-negro/' },
  ],
  knowledge: [
    { id: 'kb_payments', tenantId: 'horizon-fit', title: 'Medios de pago', type: 'policy', status: 'published', content: paymentKnowledge, updatedAt: now() },
    { id: 'kb_transfer_discount', tenantId: 'horizon-fit', title: 'Descuento por transferencia', type: 'policy', status: 'published', content: transferDiscountKnowledge, updatedAt: now() },
    { id: 'kb_shipping', tenantId: 'horizon-fit', title: 'Envíos y entregas', type: 'policy', status: 'published', content: 'Horizon Fit realiza envíos a todo el país. Los plazos y costos se confirman según destino y modalidad disponible al momento de la compra.', updatedAt: now() },
    { id: 'kb_changes', tenantId: 'horizon-fit', title: 'Cambios y devoluciones', type: 'policy', status: 'published', content: changesKnowledge, updatedAt: now() },
    { id: 'kb_sizing', tenantId: 'horizon-fit', title: 'Guía de talles', type: 'policy', status: 'published', content: 'Tomá medidas de busto, cintura y cadera con cinta flexible sobre el cuerpo, sin ajustar de más. Comparalas con la tabla de la ficha del producto. Si dudás entre dos talles, pedí medidas y nombre de la prenda; el calce depende del modelo y la elasticidad. https://horizonfit.com.ar/guia-de-talles/.', updatedAt: now() },
    { id: 'kb_brand', tenantId: 'horizon-fit', title: 'Identidad comercial', type: 'business', status: 'published', content: 'Horizon Fit es una propuesta argentina de activewear funcional pensada para entrenar y vivir en movimiento. Atención por WhatsApp y hola@horizonfit.com.ar.', updatedAt: now() },
    { id: 'kb_store_presence', tenantId: 'horizon-fit', title: 'Local, tienda física y tienda online', type: 'business', status: 'published', content: storePresenceKnowledge, updatedAt: now() },
  ],
  leads: [
    { id: 'lead_sofia', tenantId: 'horizon-fit', contactId: 'contact_sofia', conversationId: 'conv_sofia', status: 'qualified', products: ['Top falda Bordó', 'Falda conjunto bordó'], budget: null, notes: 'Talle M. Interés en cuotas.', createdAt: new Date(Date.now() - 1000 * 60 * 20).toISOString(), updatedAt: now() },
  ],
  customers: [],
  crmEvents: [],
  opportunities: [],
  tasks: [],
  orderFixtures: [
    { id: 'fixture_order_1001', tenantId: 'horizon-fit', customerId: 'customer_contact_sofia', number: 'FIXTURE-1001', status: 'processing', date: '2026-12-12T12:00:00.000Z', total: 128000, currency: 'ARS', products: ['Top falda Bordó'], source: 'woocommerce_fixture', authorized: true },
  ],
  events: [],
  alerts: [],
  telegramAlerts: [],
  feedback: [],
  settingsHistory: [{ id: 'settings_baseline_horizon_fit_v1', tenantId: 'horizon-fit', label: 'Horizon Fit · personalidad aprobada', status: 'active', settings: { assistantName: 'Horizon Fit', ...horizonFitStyle, ...defaultBehaviorSettings, model: 'mock / gpt-5-mini', businessHours: 'Lun a vie · 09:00 a 18:00', handoffRules: 'Derivar si pide una persona, reclama por un pedido o la respuesta no está respaldada por la base.', debounceMs: 750, showTypingIndicator: true }, createdAt: now(), createdBy: 'system' }],
  playgroundScenarios: [],
  automations: [],
  automationExecutions: [],
  automationJobs: [],
  messageTemplates: [],
  automationDeliveries: [],
  semanticCatalog: [],
  semanticReviews: [],
  semanticSynonyms: [],
  semanticEvents: [],
  wooProducts: [],
  wooVariations: [],
  wooCategories: [],
  wooAttributes: [],
  wooCustomers: [],
  wooOrders: [],
  wooSyncRuns: [],
  wooSyncCursors: [],
  commerceEvents: [],
  shippingRules: [],
  shippingImports: [],
  shippingQuotes: [],
  commerceExecutions: [],
  outbox: [],
  meta: {
    connectionStatus: 'not_configured',
    lastEventAt: null,
    lastReceivedMessageAt: null,
    lastMessageSentAt: null,
    lastStatusAt: null,
    lastConnectionCheckAt: null,
    lastError: null,
  },
});

function ensureFile() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, JSON.stringify(seed(), null, 2));
}

function normalizeState(state) {
  state.contacts ||= [];
  state.conversations ||= [];
  state.messages ||= [];
  state.events ||= [];
  state.alerts ||= [];
  state.telegramAlerts ||= [];
  state.feedback ||= [];
  state.settingsHistory ||= [];
  state.playgroundScenarios ||= [];
  state.outbox ||= [];
  state.notes ||= [];
  state.customers ||= [];
  state.crmEvents ||= [];
  state.opportunities ||= [];
  state.tasks ||= [];
  state.automations ||= [];
  state.automationExecutions ||= [];
  state.automationJobs ||= [];
  state.messageTemplates ||= [];
  state.automationDeliveries ||= [];
  state.semanticCatalog ||= [];
  state.semanticReviews ||= [];
  state.semanticSynonyms ||= [];
  state.semanticEvents ||= [];
  ensureWooSyncState(state);
  ensureShippingState(state);
  state.commerceExecutions ||= [];
  state.orderFixtures ||= [];
  state.audit ||= [];
  state.evidence ||= [];
  state.knowledge ||= [];
  state.knowledgeHistory ||= [];
  state.integrations ||= {};
  for (const channel of ['whatsapp', 'instagram', 'messenger', 'webchat', 'simulator']) {
    const current = state.integrations[channel] || {};
    // `enabled` is retained for old state files. It no longer controls
    // ingestion: automationEnabled only controls automatic replies.
    state.integrations[channel] = {
      ...current,
      enabled: true,
      automationEnabled: current.automationEnabled ?? current.enabled !== false,
    };
  }
  state.meta ||= {};
  const phaseDScenarios = [
    { id: 'phase-d-opportunity-interest', tenantId: 'horizon-fit', name: 'A · Consulta y oportunidad', description: 'Producto consultado, interés capturado y oportunidad visible en el pipeline.', messages: [{ text: 'Busco un conjunto bordó para entrenar en talle M.', channel: 'whatsapp' }, { text: 'Me interesa, qué opciones tienen?', channel: 'whatsapp' }], actions: [] },
    { id: 'phase-d-opportunity-return', tenantId: 'horizon-fit', name: 'B · Cliente recurrente', description: 'El cliente vuelve a escribir y actualiza la oportunidad existente.', messages: [{ text: 'Hola, sigo buscando el conjunto bordó.', channel: 'whatsapp' }, { text: 'Podés revisar si hay talle M?', channel: 'whatsapp' }], actions: [] },
    { id: 'phase-d-task-follow-up', tenantId: 'horizon-fit', name: 'C · Seguimiento interno', description: 'La consulta genera una oportunidad y una tarea para el operador.', messages: [{ text: 'Quiero hablar con una persona por una compra.', channel: 'whatsapp' }], actions: [{ type: 'create_task', title: 'Revisar consulta escalada', taskType: 'escalated' }] },
    { id: 'phase-d-fixture-conversion', tenantId: 'horizon-fit', name: 'D · Conversión con pedido fixture', description: 'Un pedido local autorizado se vincula a la oportunidad y registra una conversión verificada.', messages: [{ text: 'Quiero comprar el conjunto bordó.', channel: 'whatsapp' }], actions: [{ type: 'convert_fixture', orderId: 'fixture_order_1001' }] },
    { id: 'phase-d-separated-channel', tenantId: 'horizon-fit', name: 'E · Otro canal sin fusión', description: 'Una consulta de otro canal conserva su identidad separada.', messages: [{ text: 'Busco opciones de activewear.', channel: 'instagram' }], actions: [] },
    { id: 'phase-d-opportunity-lost', tenantId: 'horizon-fit', name: 'F · Oportunidad sin compra', description: 'Una conversación sin compra conserva el resultado de oportunidad.', messages: [{ text: 'Solo estoy averiguando por ahora.', channel: 'webchat' }], actions: [{ type: 'mark_lost', result: 'Sin compra por el momento' }] },
  ];
  for (const scenario of phaseDScenarios) if (!state.playgroundScenarios.some((item) => item.id === scenario.id)) state.playgroundScenarios.push({ ...scenario, createdAt: now(), updatedAt: now() });
  const phaseEScenarios = [
    { id: 'phase-e-handoff', tenantId: 'horizon-fit', name: 'G · Automatización de atención humana', description: 'Solicitud de operador, evento, alerta y pausa del asistente.', messages: [{ text: 'Quiero hablar con una persona del equipo.', channel: 'messenger' }], actions: [{ type: 'automation_cycle' }] },
    { id: 'phase-e-new-lead', tenantId: 'horizon-fit', name: 'H · Nuevo lead y seguimiento', description: 'Consulta comercial que genera eventos CRM y tarea de seguimiento.', messages: [{ text: 'Me interesa comprar una calza negra en talle M.', channel: 'webchat' }], actions: [{ type: 'automation_cycle' }] },
    { id: 'phase-e-opportunity-stage', tenantId: 'horizon-fit', name: 'I · Cambio de etapa', description: 'Emite un cambio de etapa y verifica la tarea de próxima acción.', messages: [{ text: 'Quiero comparar opciones antes de decidir.', channel: 'instagram' }], actions: [{ type: 'emit_event', eventType: 'opportunity.stage_changed', payload: { from: 'contacted', to: 'qualified' } }] },
    { id: 'phase-e-task-overdue', tenantId: 'horizon-fit', name: 'J · Tarea vencida', description: 'Crea una tarea vencida y procesa el evento de alerta.', messages: [{ text: 'Necesito que revisen mi consulta.', channel: 'whatsapp' }], actions: [{ type: 'create_overdue_task' }] },
    { id: 'phase-e-order-update', tenantId: 'horizon-fit', name: 'K · Pedido actualizado', description: 'Simula un cambio de estado de pedido sin llamadas externas.', messages: [{ text: 'Quiero consultar el estado de mi pedido.', channel: 'whatsapp' }], actions: [{ type: 'emit_event', eventType: 'order.status_changed', payload: { orderId: 'fixture_order_1001', orderNumber: 'HF-1001', status: 'processing' } }] },
    { id: 'phase-e-duplicate-event', tenantId: 'horizon-fit', name: 'L · Evento duplicado', description: 'Repite el mismo identificador y confirma idempotencia.', messages: [{ text: 'Hola, necesito ayuda con una compra.', channel: 'messenger' }], actions: [{ type: 'emit_event', eventId: 'phase-e-duplicate-event-1', eventType: 'customer.activity_recorded', payload: { activity: 'duplicate_test' } }, { type: 'emit_event', eventId: 'phase-e-duplicate-event-1', eventType: 'customer.activity_recorded', payload: { activity: 'duplicate_test' } }] },
    { id: 'phase-e-error', tenantId: 'horizon-fit', name: 'M · Error controlado', description: 'Regla de prueba con plantilla incompleta para validar fallo trazable y reintentos.', messages: [{ text: 'Necesito revisar una actualización.', channel: 'webchat' }], actions: [{ type: 'emit_event', eventType: 'order.status_changed', payload: { orderId: 'missing-order', orderNumber: 'HF-MISSING', status: 'shipped' } }] },
    { id: 'phase-e-restart', tenantId: 'horizon-fit', name: 'N · Recuperación tras reinicio', description: 'Evento persistido que puede retomarse después de reiniciar el backend.', messages: [{ text: 'Quiero dejar una consulta pendiente.', channel: 'instagram' }], actions: [{ type: 'automation_cycle' }] },
  ];
  for (const scenario of phaseEScenarios) if (!state.playgroundScenarios.some((item) => item.id === scenario.id)) state.playgroundScenarios.push({ ...scenario, createdAt: now(), updatedAt: now() });
  const payments = state.knowledge.find((item) => item.id === 'kb_payments');
  if (payments && /La transferencia aparece cuando está disponible/i.test(String(payments.content || ''))) {
    payments.content = paymentKnowledge;
    payments.updatedAt = now();
  }
  const storePresence = state.knowledge.find((item) => item.id === 'kb_store_presence');
  if (storePresence && !/No contamos con local físico/i.test(String(storePresence.content || ''))) {
    storePresence.title = 'Local, tienda física y tienda online';
    storePresence.content = storePresenceKnowledge;
    storePresence.updatedAt = now();
  }
  const changes = state.knowledge.find((item) => item.id === 'kb_changes');
  if (changes && changes.content !== changesKnowledge) {
    changes.content = changesKnowledge;
    changes.updatedAt = now();
  }
  if (!changes) state.knowledge.push({ id: 'kb_changes', tenantId: 'horizon-fit', title: 'Cambios y devoluciones', type: 'policy', status: 'published', content: changesKnowledge, updatedAt: now() });
  if (!state.knowledge.some((item) => item.id === 'kb_transfer_discount')) state.knowledge.push({ id: 'kb_transfer_discount', tenantId: 'horizon-fit', title: 'Descuento por transferencia', type: 'policy', status: 'published', content: transferDiscountKnowledge, updatedAt: now() });
  if (!state.knowledge.some((item) => item.id === 'kb_store_presence')) state.knowledge.push({ id: 'kb_store_presence', tenantId: 'horizon-fit', title: 'Local, tienda física y tienda online', type: 'business', status: 'published', content: storePresenceKnowledge, updatedAt: now() });
  state.meta.commercialKnowledgeVersion = COMMERCIAL_KNOWLEDGE_VERSION;
  for (const settings of Object.values(state.settings || {})) {
    Object.assign(settings, defaultBehaviorSettings, { ...defaultBehaviorSettings, ...settings });
    if (settings.showTypingIndicator === undefined) settings.showTypingIndicator = true;
  }
  for (const [tenantId, settings] of Object.entries(state.settings || {})) {
    if (!state.settingsHistory.some((item) => item.tenantId === tenantId)) state.settingsHistory.push({ id: `settings_baseline_${tenantId}`, tenantId, label: `${tenantId} · personalidad actual`, status: 'active', settings: { ...settings }, createdAt: settings.updatedAt || now(), createdBy: 'system' });
  }
  for (const item of state.outbox) {
    item.attempts = Number(item.attempts || 0);
    item.retryRequested = Boolean(item.retryRequested);
    item.channel ||= state.messages.find((message) => message.id === item.messageId)?.channel || 'simulator';
  }
  for (const contact of state.contacts) {
    contact.identities ||= [];
    if (contact.waId && !contact.identities.some((identity) => identity.channel === 'whatsapp' && identity.externalUserId === contact.waId)) {
      contact.identities.push({ channel: 'whatsapp', externalUserId: contact.waId, displayName: contact.name || null });
    }
  }
  for (const conversation of state.conversations) {
    normalizeConversationState(conversation);
    if (!conversation.channel) {
      const firstMessage = state.messages.find((message) => message.conversationId === conversation.id && message.channel);
      conversation.channel = firstMessage?.channel || 'whatsapp';
    }
    if (!conversation.externalUserId) {
      const contact = state.contacts.find((item) => item.id === conversation.contactId);
      conversation.externalUserId = contact?.waId || null;
    }
    if (conversation.channel === 'whatsapp') {
      const contact = state.contacts.find((item) => item.id === conversation.contactId);
      const current = conversation.whatsappRecipient || {};
      const bsuid = current.bsuid || contact?.whatsappUserId || (isWhatsAppBsuid(conversation.externalUserId) ? conversation.externalUserId : null) || (isWhatsAppBsuid(contact?.waId) ? contact.waId : null);
      const phoneNumber = normalizeWhatsAppPhone(current.phoneNumber || contact?.waId);
      if (bsuid || phoneNumber) conversation.whatsappRecipient = { ...current, phoneNumber: phoneNumber || current.phoneNumber || null, bsuid: bsuid || null, parentBsuid: current.parentBsuid || null };
      const verified = conversation.whatsappTestAssociation?.environment === 'test' ? conversation.whatsappTestAssociation : null;
      if (verified?.phoneNumber || verified?.bsuid) conversation.whatsappSendTarget = { phoneNumber: verified.phoneNumber || null, bsuid: verified.bsuid || null, source: 'verified_test_association' };
      else if (!conversation.whatsappSendTarget && (phoneNumber || bsuid)) conversation.whatsappSendTarget = { phoneNumber: phoneNumber || null, bsuid: bsuid || null, source: 'observed_identity' };
      if (contact) {
        if (phoneNumber) { contact.waId = phoneNumber; contact.phone = phoneNumber; }
        if (bsuid) contact.whatsappUserId = bsuid;
        const identifiers = [phoneNumber, bsuid].filter(Boolean);
        for (const identifier of identifiers) if (!contact.identities.some((item) => item.channel === 'whatsapp' && item.externalUserId === identifier)) contact.identities.push({ channel: 'whatsapp', externalUserId: identifier, displayName: contact.name || null });
      }
    }
  }
  normalizeCustomerState(state);
  normalizeOpportunityState(state);
  ensureAutomationState(state);
  ensureSemanticState(state);
  return state;
}

export function loadState() {
  ensureFile();
  return normalizeState(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
}

export function saveState(state) {
  ensureFile();
  const temp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(state, null, 2));
  fs.renameSync(temp, DATA_FILE);
}

export function mutate(fn) {
  const state = loadState();
  const result = fn(state);
  saveState(state);
  broadcastRealtime('state_changed', { at: now() });
  return result;
}

// Background workers often wake up even when there is nothing to process.
// Avoid rewriting the state file and broadcasting a dashboard refresh for a
// true no-op; otherwise every idle worker tick looks like a user-visible event.
export function mutateIfChanged(fn) {
  const state = loadState();
  const before = JSON.stringify(state);
  const result = fn(state);
  if (JSON.stringify(state) !== before) {
    saveState(state);
    broadcastRealtime('state_changed', { at: now() });
  }
  return result;
}

export const helpers = { now, id };
export const testing = { normalizeState };
export { DATA_FILE };
