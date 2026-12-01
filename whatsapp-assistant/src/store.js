import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { broadcastRealtime } from './realtime.js';
import { isWhatsAppBsuid, normalizeWhatsAppPhone } from './channels/whatsapp-identifiers.js';
import { horizonFitStyle } from './conversation-style.js';

const ROOT = path.resolve(process.cwd());
const DATA_DIR = path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'horizon-fit.json');

const now = () => new Date().toISOString();
const id = (prefix) => `${prefix}_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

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
      model: 'mock / gpt-5-mini',
      businessHours: 'Lun a vie · 09:00 a 18:00',
      handoffRules: 'Derivar si pide una persona, reclama por un pedido o la respuesta no está respaldada por la base.',
      debounceMs: 750,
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
    { id: 'prod_calsa', tenantId: 'horizon-fit', name: 'Calsa rejilla blanca', slug: 'calsa-rejilla-blanca', category: 'Activewear', price: 1500, currency: 'ARS', stockStatus: 'consultar', sizes: ['S', 'M', 'L'], description: 'Prenda de activewear de la colección Horizon Fit.', source: 'featured-products.json · snapshot local', url: 'https://horizonfit.com.ar/product/calsa-rejilla-blanca/' },
    { id: 'prod_top_bordo', tenantId: 'horizon-fit', name: 'Top falda Bordó', slug: 'top-falda-bordo', category: 'Conjuntos', price: 1500, currency: 'ARS', stockStatus: 'consultar', sizes: ['S', 'M', 'L'], description: 'Top bordó para combinar dentro de la colección de conjuntos.', source: 'featured-products.json · snapshot local', url: 'https://horizonfit.com.ar/product/top-falda-bordo/' },
    { id: 'prod_falda_bordo', tenantId: 'horizon-fit', name: 'Falda conjunto bordó', slug: 'falda-conjunto-falda-bordo', category: 'Conjuntos', price: 1500, currency: 'ARS', stockStatus: 'consultar', sizes: ['S', 'M', 'L'], description: 'Falda bordó para completar un conjunto.', source: 'featured-products.json · snapshot local', url: 'https://horizonfit.com.ar/product/falda-conjunto-falda-bordo/' },
    { id: 'prod_falda_negro', tenantId: 'horizon-fit', name: 'Falda conjunto negro', slug: 'falda-conjunto-falda-negro', category: 'Conjuntos', price: 1500, currency: 'ARS', stockStatus: 'consultar', sizes: ['S', 'M', 'L'], description: 'Falda negra para combinar con tops de la colección.', source: 'featured-products.json · snapshot local', url: 'https://horizonfit.com.ar/product/falda-conjunto-falda-negro/' },
  ],
  knowledge: [
    { id: 'kb_payments', tenantId: 'horizon-fit', title: 'Medios de pago', type: 'policy', status: 'published', content: 'La tienda ofrece tarjetas mediante Payway o Mercado Pago. Informa 3 y 6 cuotas sin interés, sujetas a tarjeta, banco y medio habilitado. La transferencia aparece cuando está disponible. Las opciones e importes finales se confirman en el checkout: https://horizonfit.com.ar/medios-de-pago/.', updatedAt: now() },
    { id: 'kb_shipping', tenantId: 'horizon-fit', title: 'Envíos y entregas', type: 'policy', status: 'published', content: 'Horizon Fit realiza envíos a todo el país. Los plazos y costos se confirman según destino y modalidad disponible al momento de la compra.', updatedAt: now() },
    { id: 'kb_changes', tenantId: 'horizon-fit', title: 'Cambios y devoluciones', type: 'policy', status: 'published', content: 'La política publicada permite solicitar cambios dentro de los 6 meses de la compra, con la prenda sin uso, lavado ni alteraciones y con etiquetas. Las devoluciones pueden solicitarse dentro de los 15 días de la recepción. Para iniciar un caso se pide número de pedido, prenda y motivo. Ver condiciones: https://horizonfit.com.ar/cambios-y-devoluciones/.', updatedAt: now() },
    { id: 'kb_sizing', tenantId: 'horizon-fit', title: 'Guía de talles', type: 'policy', status: 'published', content: 'Tomá medidas de busto, cintura y cadera con cinta flexible sobre el cuerpo, sin ajustar de más. Comparalas con la tabla de la ficha del producto. Si dudás entre dos talles, pedí medidas y nombre de la prenda; el calce depende del modelo y la elasticidad. https://horizonfit.com.ar/guia-de-talles/.', updatedAt: now() },
    { id: 'kb_brand', tenantId: 'horizon-fit', title: 'Identidad comercial', type: 'business', status: 'published', content: 'Horizon Fit es una propuesta argentina de activewear funcional pensada para entrenar y vivir en movimiento. Atención por WhatsApp y hola@horizonfit.com.ar.', updatedAt: now() },
  ],
  leads: [
    { id: 'lead_sofia', tenantId: 'horizon-fit', contactId: 'contact_sofia', conversationId: 'conv_sofia', status: 'qualified', products: ['Top falda Bordó', 'Falda conjunto bordó'], budget: null, notes: 'Talle M. Interés en cuotas.', createdAt: new Date(Date.now() - 1000 * 60 * 20).toISOString(), updatedAt: now() },
  ],
  events: [],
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
  state.outbox ||= [];
  state.notes ||= [];
  state.audit ||= [];
  state.evidence ||= [];
  state.integrations ||= {};
  state.meta ||= {};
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

export const helpers = { now, id };
export const testing = { normalizeState };
export { DATA_FILE };
