const API = '/api';
import { normalizeConversationList, normalizeConversationPayload } from './data-contract.js';

const state = { view: 'overview', token: localStorage.getItem('hf_admin_token') || '', authMode: 'legacy_token', authenticated: false, authUser: null, conversations: [], selectedId: 'conv_sofia', selectedConversation: null, manualDrafts: {}, messageView: { conversationId: '', stickToBottom: true, scrollTop: 0, messageCount: 0, unread: 0, forceScroll: false }, customers: [], selectedCustomerId: '', selectedCustomer: null, products: [], knowledge: [], leads: [], opportunities: [], selectedOpportunityId: '', selectedOpportunity: null, tasks: [], commercialMetrics: null, automations: [], automationExecutions: [], automationMetrics: null, automationJobs: [], messageTemplates: [], automationTestResult: null, semanticCatalog: [], semanticMetrics: null, semanticSynonyms: [], selectedSemanticId: '', selectedSemantic: null, commerceSync: null, commerceIntegrity: null, shippingRules: [], shippingMetrics: null, commerceWorkflows: [], commerceExecutions: [], selectedCommerceExecution: null, settings: null, settingsHistory: [], playgroundScenarios: [], alerts: [], feedback: [], playground: { sessionId: `playground:${Date.now()}`, name: 'Cliente de prueba', channel: 'whatsapp', messages: [] }, overview: null, whatsapp: null, channels: [], operators: [], telegram: null, search: '', channelFilter: '', statusFilter: '', operatorFilter: '', tagFilter: '', customerSearch: '', semanticSearch: '', semanticCategory: '', semanticFamily: '', semanticStatus: '', opportunityFilters: { stage: '', channel: '', operator: '', priority: '', product: '', from: '', to: '' }, taskFilter: 'open' };
const metaReviewParams = new URLSearchParams(window.location.search);
state.metaReview = metaReviewParams.get('mode') === 'meta-review';
state.reviewConversationId = metaReviewParams.get('conversation') || '';
if (state.metaReview) {
  state.view = 'inbox';
  state.channelFilter = 'instagram';
  document.documentElement.classList.add('meta-review-mode');
}
state.selectedKnowledge = null;
state.knowledgeDraft = null;
state.knowledgeDirty = false;

const $ = (selector, root = document) => root.querySelector(selector);
const esc = (value = '') => String(value).replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
const fmtTime = (value) => new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
const fmtDate = (value) => new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: 'short' }).format(new Date(value));
const money = (value) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(value || 0);
const channelLabel = (channel) => ({ whatsapp: 'WhatsApp', instagram: 'Instagram', messenger: 'Messenger', webchat: 'Web', simulator: 'Simulador' }[channel] || channel || 'Canal');

let tokenPrompt = null;
let loginPrompt = null;
async function ensureSession() {
  if (state.authenticated) return;
  if (state.authMode !== 'credentials') return ensureAdminToken();
  if (!loginPrompt) loginPrompt = new Promise((resolve) => {
    document.querySelector('#hf-login')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'hf-login';
    overlay.innerHTML = `<div class="login-panel"><div class="brand login-brand"><div class="brand-mark">hf</div><div><strong>Horizon Fit</strong><span>Assistant OS</span></div></div><h1>Ingresar al panel</h1><p>Usá las credenciales del administrador.</p><form id="hf-login-form"><label>Usuario<input name="username" autocomplete="username" required /></label><label>Contraseña<input name="password" type="password" autocomplete="current-password" required /></label><div id="hf-login-error" class="login-error" role="alert"></div><button class="button lime" type="submit">Ingresar</button></form></div>`;
    document.body.appendChild(overlay);
    const form = overlay.querySelector('form');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = form.querySelector('button');
      const error = overlay.querySelector('#hf-login-error');
      button.disabled = true;
      error.textContent = '';
      try {
        const body = Object.fromEntries(new FormData(form));
        const response = await fetch(`${API}/auth/login`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error === 'too_many_login_attempts' ? 'Demasiados intentos. Probá más tarde.' : 'Usuario o contraseña incorrectos.');
        state.authenticated = true;
        state.authUser = data.username || body.username;
        overlay.remove();
        resolve();
      } catch (loginError) {
        error.textContent = loginError.message;
        button.disabled = false;
      }
    });
    overlay.querySelector('input[name="username"]').focus();
  }).finally(() => { loginPrompt = null; });
  await loginPrompt;
}
async function ensureAdminToken() {
  if (state.token) return;
  if (!tokenPrompt) tokenPrompt = new Promise((resolve) => {
    document.querySelector('#hf-token-login')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'hf-token-login';
    overlay.innerHTML = `<div class="login-panel"><div class="brand login-brand"><div class="brand-mark">hf</div><div><strong>Horizon Fit</strong><span>Assistant OS</span></div></div><h1>Ingresar al panel</h1><p>Usá el ADMIN_TOKEN configurado para esta instancia local.</p><form id="hf-token-form"><label>Token administrativo<input name="token" type="password" autocomplete="current-password" required /></label><div id="hf-token-error" class="login-error" role="alert"></div><button class="button lime" type="submit">Ingresar</button></form></div>`;
    document.body.appendChild(overlay);
    const form = overlay.querySelector('form');
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = String(new FormData(form).get('token') || '').trim();
      if (!value) return;
      state.token = value;
      localStorage.setItem('hf_admin_token', value);
      overlay.remove();
      resolve();
    });
    overlay.querySelector('input[name="token"]').focus();
  }).finally(() => { tokenPrompt = null; });
  await tokenPrompt;
  if (!state.token) throw new Error('Token administrativo requerido');
}

async function api(path, options = {}) {
  await ensureSession();
  const request = () => fetch(`${API}${path}`, { ...options, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}), ...(options.headers || {}) } });
  const attemptedToken = state.token;
  let response = await request();
  if (response.status === 401) {
    if (state.authMode === 'credentials') { state.authenticated = false; state.authUser = null; await ensureSession(); }
    else if (state.token === attemptedToken) { state.token = ''; localStorage.removeItem('hf_admin_token'); await ensureAdminToken(); }
    response = await request();
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Error ${response.status}`);
  return data;
}

function toast(message) { const el = $('#toast'); el.textContent = message; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 2400); }
function setView(view) { state.view = view; document.querySelectorAll('.nav-item[data-view]').forEach((button) => button.classList.toggle('active', button.dataset.view === view)); render(); }

function channelIndicator(channel) {
  const connection = channel?.connectionStatus || 'not_configured';
  if (['error', 'auth_error', 'failed'].includes(connection)) return { className: 'status-red', label: 'Error técnico o conexión fallida' };
  if (connection === 'not_configured' || connection === 'configured_not_checked' || channel?.status === 'available' && channel?.diagnostics?.credentialsConfigured !== true && connection !== 'connected') return { className: 'status-gray', label: 'Canal sin configurar' };
  if (channel?.automationEnabled === false) return { className: 'status-yellow', label: 'Bot pausado; conexión disponible' };
  return { className: 'status-green', label: 'Bot encendido y conexión operativa' };
}

function updateChannelIndicators() {
  for (const indicator of document.querySelectorAll('[data-channel-status]')) {
    const channel = state.channels.find((item) => item.id === indicator.dataset.channelStatus);
    const status = channelIndicator(channel);
    indicator.className = `channel-status-dot ${status.className}`;
    indicator.title = `${channelLabel(indicator.dataset.channelStatus)}: ${status.label}`;
    indicator.setAttribute('aria-label', status.label);
  }
}

function reviewChannelStatus(id) {
  const channel = state.channels.find((item) => item.id === id);
  const indicator = channelIndicator(channel);
  return { channel, indicator };
}

function metaReviewBanner() {
  if (!state.metaReview) return '';
  const { channel, indicator } = reviewChannelStatus('instagram');
  const statusText = channel ? indicator.label : 'Estado pendiente de comprobar';
  return `<div class="meta-review-banner" role="status"><div><span class="meta-review-kicker">META APP REVIEW</span><strong>Horizon Fit Assistant</strong><span class="meta-review-separator">/</span><span>Instagram Direct</span></div><div class="meta-review-proof"><i class="channel-status-dot ${indicator.className}"></i><span>${esc(statusText)}</span><span class="meta-review-live">Datos reales del canal</span></div></div>`;
}

function shell(title, subtitle, actions = '') { return `${metaReviewBanner()}<div class="topbar"><div><p class="eyebrow">HORIZON FIT / ASSISTANT OS</p><h1 class="page-title">${title}</h1><p class="page-subtitle">${subtitle}</p></div><div class="top-actions">${actions}</div></div>`; }

function overviewView() {
  const o = state.overview || {};
  const m = o.commercial || {};
  const activity = Array.isArray(o.activityByDay) ? o.activityByDay : [];
  const maxActivity = Math.max(1, ...activity.map((item) => Math.max(item.inbound || 0, item.outbound || 0)));
  const recentConversations = (state.conversations || []).slice(0, 4);
  const overviewActions = state.metaReview
    ? '<button class="button secondary" id="refresh-overview">↻ Actualizar</button><button class="button lime" data-view="inbox">Abrir Instagram</button>'
    : '<button class="button secondary" id="refresh-overview">↻ Actualizar</button><button class="button lime" data-view="playground">Probar asistente</button>';
  const reviewStatus = state.metaReview ? (() => {
    const instagram = reviewChannelStatus('instagram');
    const commerce = state.commerceSync?.status || state.commerceSync?.state || 'Integración consultable desde el flujo real';
    return `<section class="meta-review-overview surface"><div><span class="meta-review-kicker">RECORRIDO DE REVISIÓN</span><h2 class="surface-title">Instagram Direct conectado al motor comercial</h2><p class="surface-note">La demostración usa el webhook existente, OpenAI y el catálogo real de WooCommerce. No se cargan respuestas ni productos de ejemplo.</p></div><div class="meta-review-overview-status"><span><i class="channel-status-dot ${instagram.indicator.className}"></i>Instagram · ${esc(instagram.indicator.label)}</span><span><i class="status-dot status-dot-lime"></i>WooCommerce · ${esc(String(commerce))}</span></div></section>`;
  })() : '';
  return `${shell('Overview', 'Una lectura rápida de la operación comercial del asistente.', overviewActions)}
    ${reviewStatus}
    <section class="metrics">
      <div class="metric"><span class="metric-label">Conversaciones activas</span><strong class="metric-value">${o.activeConversations || 0}</strong><span class="metric-delta">persistidas</span></div>
      <div class="metric"><span class="metric-label">Consultas recibidas</span><strong class="metric-value">${o.received || 0}</strong><span class="metric-delta">histórico local</span></div>
      <div class="metric"><span class="metric-label">Leads generados</span><strong class="metric-value">${o.leads || 0}</strong><span class="metric-delta">pipeline actual</span></div>
      <div class="metric"><span class="metric-label">Pendientes de atención</span><strong class="metric-value">${o.pendingHuman || 0}</strong><span class="metric-delta" style="color:#a66d48">requieren acción</span></div>
     </section>
     <section class="surface" style="margin-bottom:18px"><div class="surface-header"><div><h2 class="surface-title">Alertas de atención</h2><p class="surface-note">Solicitudes humanas y eventos que requieren revisión.</p></div><span class="tag orange">${o.openAlerts || 0} abiertas</span></div><div class="stack">${state.alerts.filter((item) => item.status === 'open').slice(0, 4).map((item) => `<div class="sim-note"><strong>${esc(item.title)}</strong><br><span>${esc(item.message || '')}</span><br><button class="button secondary" data-ack-alert="${esc(item.id)}" style="margin-top:7px">Marcar atendida</button></div>`).join('') || '<span class="muted">No hay alertas abiertas.</span>'}</div></section>
     <section class="surface" style="margin-bottom:18px"><div class="surface-header"><div><h2 class="surface-title">Operación comercial</h2><p class="surface-note">Métricas calculadas desde CRM, oportunidades y tareas persistidas.</p></div><button class="text-link" data-view="opportunities">Abrir oportunidades</button></div><div class="metrics"><div class="metric"><span class="metric-label">Oportunidades abiertas</span><strong class="metric-value">${m.openOpportunities || 0}</strong><span class="metric-delta">${m.staleOpportunities || 0} sin actividad</span></div><div class="metric"><span class="metric-label">Conversión verificada</span><strong class="metric-value">${m.conversionRate || 0}%</strong><span class="metric-delta">${m.converted || 0} pedidos</span></div><div class="metric"><span class="metric-label">Tareas pendientes</span><strong class="metric-value">${m.pendingTasks || 0}</strong><span class="metric-delta" style="color:#a66d48">${m.overdueTasks || 0} vencidas</span></div><div class="metric"><span class="metric-label">Promedio por etapa</span><strong class="metric-value">${m.averageDaysPerStage || 0} d</strong><span class="metric-delta">historial registrado</span></div></div></section>
     <section class="grid-2">
      <div class="surface"><div class="surface-header"><div><h2 class="surface-title">Actividad de conversaciones</h2><p class="surface-note">Últimos 7 días · mensajes recibidos y respondidos</p></div><span class="mono muted" style="font-size:10px">ÚLTIMOS 7 DÍAS</span></div><div class="chart">${activity.map((item) => `<div class="bar-group"><i class="bar" style="height:${item.inbound ? Math.max(8, Math.round((item.inbound / maxActivity) * 100)) : 0}%" title="${item.inbound || 0} recibidos"></i><i class="bar" style="height:${item.outbound ? Math.max(8, Math.round((item.outbound / maxActivity) * 100)) : 0}%" title="${item.outbound || 0} respondidos"></i><span class="bar-label">${esc(item.label)}</span></div>`).join('') || '<div class="empty-state">Sin actividad en los últimos 7 días.</div>'}</div><div class="legend"><span><i></i>Mensajes recibidos</span><span><i class="lime"></i>Respuestas IA</span></div></div>
      <div class="surface"><div class="surface-header"><div><h2 class="surface-title">Actividad reciente</h2><p class="surface-note">Conversaciones persistidas en este workspace</p></div><button class="text-link" data-view="inbox">Ver bandeja</button></div><div class="activity-list">${recentConversations.map((item, index) => { const eventLabel = item.lastMessage?.toolCalls?.[0]?.name || (item.humanState === 'pending' ? 'requiere atención' : 'conversación'); return `<div class="activity"><i class="activity-dot" style="background:${['var(--blue)', 'var(--orange)', 'var(--green)', 'var(--lime)'][index % 4]}"></i><div class="activity-copy"><strong>${esc(item.contact?.name || 'Contacto sin nombre')}</strong> ${esc(item.lastMessage?.text || item.summary || 'Conversación sin mensajes')}<span class="activity-time">${item.updatedAt ? esc(fmtTime(item.updatedAt)) : 'sin fecha'} · ${esc(eventLabel)}</span></div></div>`; }).join('') || '<div class="empty-state">Todavía no hay conversaciones persistidas.</div>'}</div></div>
    </section>`;
}

function conversationRow(item) {
  const first = (item.contact?.name || '?').split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  const statusTag = item.status === 'resolved' ? '<span class="tag">Resuelta</span>' : item.status === 'closed' ? '<span class="tag">Cerrada</span>' : '';
  const tag = item.humanState === 'pending' || item.humanState === 'human' ? '<span class="tag orange">Humano</span>' : statusTag || (item.contact?.tags?.[0] ? `<span class="tag green">${esc(item.contact.tags[0])}</span>` : '');
  const reliability = item.technicalError ? '<span class="tag orange">Error técnico</span>' : item.deliveryErrors ? `<span class="tag orange">${item.deliveryErrors} pendientes</span>` : '';
  return `<div class="conversation-row ${state.selectedId === item.id ? 'selected' : ''}" data-conversation="${item.id}"><div class="avatar">${first}</div><div class="conv-copy"><div class="conv-top"><span class="conv-name">${esc(item.contact?.name || 'Sin nombre')}</span><span class="conv-time">${item.updatedAt ? fmtTime(item.updatedAt) : ''}</span></div><div class="conv-preview">${esc(item.lastMessage?.text || item.summary || 'Sin mensajes')}</div><div class="conv-bottom"><span class="tag">${esc(channelLabel(item.channel))}</span>${tag}${reliability}${item.unread ? `<span class="tag">${item.unread} nuevas</span>` : ''}</div></div></div>`;
}

function messageBubble(message) { const failed = message.direction === 'outbound' && ['failed', 'retry_pending'].includes(message.status); const detail = message.errorInfo || message.technicalError; const feedback = message.direction === 'outbound' && message.source === 'assistant' ? `<button class="text-link" data-feedback-message="${esc(message.id)}" style="font-size:10px;margin-left:8px">Marcar problema</button>` : ''; return `<div class="bubble-row ${message.direction}"><div class="bubble">${esc(message.text).replaceAll('\n', '<br>')}<div class="bubble-meta"><span>${fmtTime(message.createdAt)}</span>${message.direction === 'outbound' ? `<span>${message.status === 'read' ? '✓✓' : message.status === 'delivered' ? '✓✓' : message.status === 'failed' ? '⚠' : '✓'}</span>${feedback}` : ''}</div>${failed ? `<div class="sim-note" style="margin-top:8px;background:#fff0e6;border-color:#f2d2bc;color:#8e5b37"><strong>${esc(detail?.kind || 'delivery_error')}</strong>${detail?.message ? ` · ${esc(detail.message)}` : ''}<br><button class="button secondary" data-retry-message="${esc(message.id)}" style="margin-top:6px">Reintentar envío</button></div>` : ''}${message.toolCalls?.length ? `<div class="bubble-tools">${message.toolCalls.map((tool) => `<span class="tool-chip">⌁ ${esc(tool.name)}</span>`).join('')}</div>` : ''}</div></div>`; }

function inboxView() {
  const c = state.selectedConversation; const first = (c?.contact?.name || '?').split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  return `${shell('Bandeja de conversaciones', 'Atendé cada consulta desde una vista compartida entre IA y equipo.', '<button class="button secondary" id="simulate-new">＋ Simular mensaje</button>')}
    <section class="inbox-layout"><div class="conversation-list"><div class="inbox-pane-title"><h2>Conversaciones</h2><span class="count-label">${state.conversations.length} activas</span></div><div class="conversation-search"><input id="conversation-search" value="${esc(state.search)}" placeholder="Buscar contacto o mensaje…" /><select id="channel-filter" style="width:100%;height:30px;margin-top:7px;border:1px solid var(--line);border-radius:7px;padding:0 8px;font-size:10px;background:#fff"><option value="">Todos los canales</option>${state.channels.filter((channel) => channel.id !== 'simulator').map((channel) => `<option value="${channel.id}" ${state.channelFilter === channel.id ? 'selected' : ''}>${esc(channel.label)}</option>`).join('')}<option value="simulator" ${state.channelFilter === 'simulator' ? 'selected' : ''}>Simulador</option></select></div><div id="conversation-list-items">${state.conversations.map(conversationRow).join('')}</div></div>
    <div class="message-pane">${c ? `<div class="conversation-header"><div class="contact-heading"><div class="avatar">${first}</div><div><strong>${esc(c.contact?.name || 'Contacto')}</strong><span>${esc(channelLabel(c.channel))} · ${esc(c.contact?.phone || c.externalUserId || 'Identidad externa')} · ${c.assistantEnabled ? 'Asistente activo' : 'Atención humana'}</span></div></div><div class="message-tools"><button class="icon-button" title="Marcar leído">✓</button><button class="icon-button" id="handoff-button" title="Derivar">↗</button></div></div><div class="messages" id="messages">${c.messages.length ? '<div class="date-divider">HOY</div>' + c.messages.map(messageBubble).join('') : '<div class="empty-state">Todavía no hay mensajes en esta conversación.</div>'}</div><div class="composer"><textarea id="manual-message" placeholder="Escribí una respuesta manual…"></textarea><button class="button" id="send-manual">Enviar</button></div>` : '<div class="empty-state">Elegí una conversación</div>'}</div>
    <aside class="context-pane">${c ? `<div class="context-section profile"><div class="avatar">${first}</div><strong>${esc(c.contact?.name || 'Contacto')}</strong><span>${esc(c.contact?.phone || 'Sin teléfono')}</span></div><div class="context-section"><h3 class="context-title">Estado</h3><div class="switch-row"><span>Asistente activo</span><button class="switch ${c.assistantEnabled ? 'on' : ''}" id="assistant-switch"><i></i></button></div><div class="detail-row"><span>Modo</span><strong>${c.humanState === 'pending' ? 'Pendiente de humano' : c.humanState === 'human' ? 'Operador' : 'Automático'}</strong></div><div class="detail-row"><span>Última interacción</span><strong>${fmtDate(c.updatedAt)}</strong></div></div><div class="context-section"><h3 class="context-title">Resumen de memoria</h3><p class="muted" style="font-size:11px;line-height:1.55;margin:0">${esc(c.summary || 'El asistente todavía no generó un resumen.')}</p></div><div class="context-section"><h3 class="context-title">Acciones</h3><div class="stack"><button class="button secondary" id="takeover-button">Tomar conversación</button><button class="button lime" id="reactivate-button">Reactivar asistente</button></div></div>` : ''}</aside></section>`;
}

function knowledgeView() {
  const selected = state.selectedKnowledge;
  const draft = selected ? (state.knowledgeDraft || selected) : null;
  const statusLabel = { draft: 'Borrador', published: 'Publicado', archived: 'Archivado' };
  const statusClass = { draft: 'orange', published: 'green', archived: '' };
  const rows = state.knowledge.map((item) => `<tr class="knowledge-row" data-knowledge-id="${esc(item.id)}" tabindex="0" role="button"><td><strong>${esc(item.title)}</strong><br><span class="muted">${esc(String(item.content || '').slice(0, 95))}${String(item.content || '').length > 95 ? '…' : ''}</span></td><td>${esc(item.type)}</td><td><span class="tag ${statusClass[item.status] || ''}">${esc(statusLabel[item.status] || item.status || 'Borrador')}</span></td><td class="mono muted">${fmtDate(item.updatedAt)}</td></tr>`).join('');
  const editor = draft ? `<section class="surface knowledge-editor" id="knowledge-editor"><div class="surface-header"><div><h2 class="surface-title">${draft.id ? 'Editar entrada' : 'Nueva entrada'}</h2><p class="surface-note">Los borradores quedan fuera del conocimiento que usa el asistente.</p></div><button class="button secondary" id="knowledge-close" type="button">Cerrar</button></div><div class="form-grid"><div class="field full"><label for="knowledge-title">Título</label><input id="knowledge-title" value="${esc(draft.title || '')}" maxlength="240" /></div><div class="field"><label for="knowledge-type">Tipo</label><select id="knowledge-type"><option value="faq" ${draft.type === 'faq' ? 'selected' : ''}>FAQ</option><option value="policy" ${draft.type === 'policy' ? 'selected' : ''}>Política</option><option value="business" ${draft.type === 'business' ? 'selected' : ''}>Negocio</option><option value="product" ${draft.type === 'product' ? 'selected' : ''}>Producto</option><option value="shipping" ${draft.type === 'shipping' ? 'selected' : ''}>Envíos</option><option value="other" ${draft.type === 'other' ? 'selected' : ''}>Otro</option></select></div><div class="field"><label for="knowledge-status">Estado</label><select id="knowledge-status"><option value="draft" ${draft.status === 'draft' ? 'selected' : ''}>Borrador</option><option value="published" ${draft.status === 'published' ? 'selected' : ''}>Publicado</option><option value="archived" ${draft.status === 'archived' ? 'selected' : ''}>Archivado</option></select></div><div class="field full"><label for="knowledge-content">Contenido aprobado</label><textarea id="knowledge-content" maxlength="20000">${esc(draft.content || '')}</textarea></div></div><div class="form-actions"><span class="muted knowledge-dirty-state">${state.knowledgeDirty ? 'Cambios sin guardar' : `Última actualización: ${fmtDate(draft.updatedAt)}`}</span><button class="button secondary" id="knowledge-cancel" type="button">Cancelar</button><button class="button lime" id="knowledge-save" type="button">Guardar</button></div></section>` : '';
  return `${shell('Base de conocimiento', 'Información editable que el asistente puede usar y citar sin inventar.', '<button class="button lime" id="add-kb">＋ Agregar entrada</button>')}<section class="table-surface"><table class="data-table"><thead><tr><th>Entrada</th><th>Tipo</th><th>Estado</th><th>Actualizado</th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="empty-state">Todavía no hay entradas.</td></tr>'}</tbody></table></section>${editor}`;
}

function leadsView() { return `${shell('Leads', 'Intereses detectados por el asistente y listos para seguimiento.', '<button class="button secondary" id="export-leads">↓ Exportar CSV</button>')}<section class="table-surface"><table class="data-table"><thead><tr><th>Contacto</th><th>Productos de interés</th><th>Estado</th><th>Notas</th><th>Última actualización</th></tr></thead><tbody>${state.leads.map((lead) => `<tr><td><strong>${esc(lead.contact?.name || 'Sin nombre')}</strong><br><span class="muted">${esc(lead.contact?.phone || '')}</span></td><td>${(lead.products || []).map((product) => `<span class="tag">${esc(product)}</span>`).join(' ') || '—'}</td><td><span class="tag ${lead.status === 'qualified' ? 'green' : 'orange'}">${esc(lead.status)}</span></td><td>${esc(lead.notes || '—')}</td><td class="mono muted">${fmtDate(lead.updatedAt)}</td></tr>`).join('')}</tbody></table></section>`; }

function customersView() {
  const customer = state.selectedCustomer;
  const initials = (customer?.displayName || '?').split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  const rows = state.customers.map((item) => `<button class="conversation-row ${item.id === state.selectedCustomerId ? 'selected' : ''}" data-customer="${esc(item.id)}"><div class="avatar">${esc((item.displayName || '?').split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase())}</div><div class="conv-copy"><div class="conv-top"><span class="conv-name">${esc(item.displayName)}</span><span class="conv-time">${item.lastInteractionAt ? fmtDate(item.lastInteractionAt) : ''}</span></div><div class="conv-preview">${esc((item.emails?.[0]?.value || item.phones?.[0]?.value || 'Sin contacto principal'))}</div><div class="conv-bottom"><span class="tag">${item.conversationCount || 0} conversaciones</span><span class="tag">${item.leadCount || 0} leads</span>${(item.tags || []).slice(0, 1).map((tag) => `<span class="tag green">${esc(tag)}</span>`).join('')}</div></div></button>`).join('');
  return `${shell('Clientes', 'Ficha centralizada de clientes, identidades y actividad comercial.', '<button class="button lime" id="new-customer">＋ Nuevo cliente</button>')}<section class="inbox-layout"><div class="conversation-list"><div class="inbox-pane-title"><h2>Clientes</h2><span class="count-label">${state.customers.length} registros</span></div><div class="conversation-search"><input id="customer-search" value="${esc(state.customerSearch)}" placeholder="Buscar nombre, email, teléfono o ID…" /></div><div id="customer-list-items">${rows || '<div class="empty-state">No hay clientes que coincidan.</div>'}</div></div><div class="message-pane">${customer ? `<div class="surface" style="margin:16px"><div class="context-section profile"><div class="avatar">${initials}</div><strong>${esc(customer.displayName)}</strong><span>${esc(customer.emails?.[0]?.value || customer.phones?.[0]?.value || 'Sin contacto principal')}</span><span class="muted">${customer.wooCustomerId ? `WooCommerce #${esc(customer.wooCustomerId)}` : 'WooCommerce sin vincular'}</span></div><div class="grid-2" style="padding:0 16px 16px"><div class="context-section"><h3 class="context-title">Canales e identidades</h3>${(customer.identities || []).map((identity) => `<div class="detail-row"><span>${esc(channelLabel(identity.channel))}</span><strong class="mono">${esc(identity.externalUserId)}</strong></div>`).join('') || '<span class="muted">Sin identidades vinculadas.</span>'}<button class="button secondary" id="link-customer-identity" style="margin-top:10px">Vincular identidad</button></div><div class="context-section"><h3 class="context-title">Actividad comercial</h3><div class="detail-row"><span>Conversaciones</span><strong>${customer.conversations?.length || 0}</strong></div><div class="detail-row"><span>Leads</span><strong>${customer.leads?.length || 0}</strong></div><div class="detail-row"><span>Oportunidades</span><strong>${customer.opportunities?.length || 0}</strong></div><div class="detail-row"><span>Pedidos</span><strong>${customer.orders?.length || 0}</strong></div><div class="bubble-tools">${(customer.tags || []).map((tag) => `<span class="tag">${esc(tag)}</span>`).join(' ')}</div></div></div><div class="context-section" style="padding:0 16px 16px"><h3 class="context-title">Oportunidades</h3><div class="stack">${(customer.opportunities || []).map((opportunity) => `<button class="button secondary" data-opportunity="${esc(opportunity.id)}">${esc(opportunityStageLabel(opportunity.stage))} · ${esc(opportunity.productRefs?.[0]?.name || 'Sin producto')}</button>`).join('') || '<span class="muted">Sin oportunidades todavía.</span>'}</div></div><div class="context-section" style="padding:0 16px 16px"><h3 class="context-title">Preferencias y productos</h3><div class="bubble-tools">${(customer.preferences || []).map((item) => `<span class="tag">${esc(item)}</span>`).join(' ') || '<span class="muted">Sin preferencias declaradas.</span>'}</div><div class="bubble-tools" style="margin-top:8px">${(customer.productsOfInterest || []).map((item) => `<span class="tag green">${esc(item)}</span>`).join(' ') || '<span class="muted">Sin productos registrados.</span>'}</div></div><div class="context-section" style="padding:0 16px 16px"><h3 class="context-title">Conversaciones vinculadas</h3><div class="stack">${(customer.conversations || []).map((conversation) => `<button class="button secondary" data-open-conversation="${esc(conversation.id)}">${esc(channelLabel(conversation.channel))} · ${esc(conversation.summary || 'Abrir conversación')}</button>`).join('') || '<span class="muted">Todavía no hay conversaciones vinculadas.</span>'}</div></div></div>` : '<div class="empty-state">Elegí un cliente para ver su ficha.</div>'}</div><aside class="context-pane">${customer ? `<div class="context-section"><h3 class="context-title">Timeline</h3><div class="stack">${(customer.timeline || []).slice(0, 12).map((event) => `<div class="sim-note"><strong>${esc(event.type)}</strong><br>${esc(event.label || '')}<br><small>${fmtDate(event.createdAt)}</small></div>`).join('') || '<span class="muted">Sin actividad todavía.</span>'}</div></div><div class="context-section"><h3 class="context-title">Pedidos vinculados</h3><div class="stack">${(customer.orders || []).map((order) => `<div class="sim-note"><strong>${esc(order.number)}</strong><br>${esc(order.status)} · ${money(order.total)}<br><small>${esc(order.source === 'woocommerce_fixture' ? 'Fixture local' : 'WooCommerce')}</small></div>`).join('') || '<span class="muted">No hay pedidos autorizados.</span>'}</div></div><div class="context-section"><h3 class="context-title">Tareas pendientes</h3><div class="stack">${(customer.tasks || []).filter((task) => task.status !== 'completed').map((task) => `<div class="sim-note"><strong>${esc(task.title)}</strong><br>${task.overdue ? 'Vencida' : 'Pendiente'}${task.dueAt ? ` · ${fmtDate(task.dueAt)}` : ''}</div>`).join('') || '<span class="muted">No hay tareas pendientes.</span>'}</div></div><div class="context-section"><h3 class="context-title">Notas del equipo</h3><div class="stack">${(customer.notes || []).slice(-5).map((note) => `<div class="sim-note"><strong>${esc(note.author)}</strong><br>${esc(note.text)}<br><small>${fmtDate(note.createdAt)}</small></div>`).join('') || '<span class="muted">Sin notas.</span>'}</div><textarea id="customer-note-input" placeholder="Agregar nota interna…" style="margin-top:9px"></textarea><button class="button secondary" id="customer-add-note" style="margin-top:7px">Guardar nota</button></div>` : ''}</aside></section>`;
}

function crmLeadsView() {
  const pipeline = ['new', 'contacted', 'interested', 'qualified', 'follow_up', 'converted', 'lost'];
  return `${shell('Leads', 'Seguimiento comercial conectado a clientes y conversaciones.', '<button class="button secondary" id="export-leads">↓ Exportar CSV</button>')}<section class="table-surface"><table class="data-table"><thead><tr><th>Cliente</th><th>Interés</th><th>Origen</th><th>Estado</th><th>Responsable</th><th>Actualización</th></tr></thead><tbody>${state.leads.map((lead) => `<tr><td><button class="text-link" data-customer="${esc(lead.customer?.id || '')}"><strong>${esc(lead.contact?.name || lead.customer?.displayName || 'Sin nombre')}</strong></button><br><span class="muted">${esc(lead.contact?.phone || lead.customer?.emails?.[0]?.value || '')}</span></td><td>${[...(lead.products || []), ...(lead.categories || [])].map((item) => `<span class="tag">${esc(item)}</span>`).join(' ') || '—'}</td><td>${esc(lead.channel || 'Conversación')}</td><td><select class="lead-status-select" data-lead="${esc(lead.id)}">${pipeline.map((status) => `<option value="${status}" ${lead.status === status ? 'selected' : ''}>${esc(status)}</option>`).join('')}</select></td><td><select class="lead-assignee-select" data-lead="${esc(lead.id)}"><option value="">Sin asignar</option>${(state.operators || []).map((operator) => `<option value="${esc(operator.id)}" ${lead.assignedTo === operator.id ? 'selected' : ''}>${esc(operator.name)}</option>`).join('')}</select></td><td class="mono muted">${fmtDate(lead.updatedAt)}</td></tr>`).join('') || '<tr><td colspan="6">No hay leads para mostrar.</td></tr>'}</tbody></table></section>`;
}
leadsView = crmLeadsView;

function opportunityStageLabel(stage) { return ({ new: 'Nuevo', contacted: 'Contactado', interested: 'Interesado', qualified: 'Calificado', follow_up: 'En seguimiento', converted: 'Convertido', lost: 'Perdido' }[stage] || stage); }
function opportunityCard(opportunity) {
  const customer = opportunity.customer?.displayName || 'Sin cliente';
  const product = opportunity.productRefs?.map((ref) => ref.name || ref.productId).filter(Boolean).slice(0, 2).join(' · ') || 'Sin producto identificado';
  return `<button class="sim-note opportunity-card ${state.selectedOpportunityId === opportunity.id ? 'selected' : ''}" data-opportunity="${esc(opportunity.id)}" style="text-align:left;width:100%;cursor:pointer"><div style="display:flex;justify-content:space-between;gap:8px"><strong>${esc(customer)}</strong><span class="tag ${opportunity.priority === 'urgent' || opportunity.priority === 'high' ? 'orange' : ''}">${esc(opportunity.priority)}</span></div><div class="muted" style="margin-top:7px">${esc(product)}</div><div class="muted" style="margin-top:7px;font-size:10px">${esc(opportunity.channel || 'sin canal')} · ${fmtDate(opportunity.lastActivityAt)}</div><div style="display:flex;gap:6px;margin-top:9px;align-items:center"><span class="tag">${opportunity.tasks?.filter((task) => task.status !== 'completed').length || 0} tareas</span>${opportunity.nextAction ? `<span class="muted" style="font-size:10px">${esc(opportunity.nextAction)}</span>` : ''}</div></button>`;
}
function opportunitiesView() {
  const stages = ['new', 'contacted', 'interested', 'qualified', 'follow_up', 'converted', 'lost'];
  const filters = state.opportunityFilters;
  const filtered = state.opportunities.filter((item) => { const products = (item.productRefs || []).map((ref) => `${ref.name || ''} ${ref.productId || ''} ${ref.variationId || ''}`).join(' ').toLowerCase(); return (!filters.stage || item.stage === filters.stage) && (!filters.channel || item.channel === filters.channel) && (!filters.operator || item.assignedTo === filters.operator) && (!filters.priority || item.priority === filters.priority) && (!filters.product || products.includes(filters.product.toLowerCase())) && (!filters.from || String(item.updatedAt || '') >= filters.from) && (!filters.to || String(item.updatedAt || '') <= `${filters.to}T23:59:59.999Z`); });
  const grouped = Object.fromEntries(stages.map((stage) => [stage, filtered.filter((item) => item.stage === stage)]));
  const selected = state.selectedOpportunity;
  return `${shell('Oportunidades', 'Gestioná intereses comerciales, próximas acciones y conversiones verificadas.', '<button class="button secondary" id="refresh-opportunities">↻ Actualizar</button><button class="button lime" id="new-opportunity">＋ Nueva oportunidad</button>')}
    <section class="surface" style="margin-bottom:18px"><div class="form-grid"><div class="field"><label>Canal</label><select id="opportunity-channel-filter"><option value="">Todos</option><option value="whatsapp" ${filters.channel === 'whatsapp' ? 'selected' : ''}>WhatsApp</option><option value="instagram" ${filters.channel === 'instagram' ? 'selected' : ''}>Instagram</option><option value="messenger" ${filters.channel === 'messenger' ? 'selected' : ''}>Messenger</option><option value="webchat" ${filters.channel === 'webchat' ? 'selected' : ''}>Webchat</option></select></div><div class="field"><label>Etapa</label><select id="opportunity-stage-filter"><option value="">Todas</option>${['new','contacted','interested','qualified','follow_up','converted','lost'].map((stage) => `<option value="${stage}" ${filters.stage === stage ? 'selected' : ''}>${opportunityStageLabel(stage)}</option>`).join('')}</select></div><div class="field"><label>Prioridad</label><select id="opportunity-priority-filter"><option value="">Todas</option>${['low','normal','high','urgent'].map((priority) => `<option value="${priority}" ${filters.priority === priority ? 'selected' : ''}>${priority}</option>`).join('')}</select></div><div class="field"><label>Responsable</label><select id="opportunity-operator-filter"><option value="">Todos</option>${state.operators.map((operator) => `<option value="${esc(operator.id)}" ${filters.operator === operator.id ? 'selected' : ''}>${esc(operator.name)}</option>`).join('')}</select></div><div class="field"><label>Producto, ID o variante</label><input id="opportunity-product-filter" value="${esc(filters.product)}" placeholder="Buscar producto" /></div><div class="field"><label>Actividad desde</label><input id="opportunity-from-filter" type="date" value="${esc(filters.from)}" /></div><div class="field"><label>Actividad hasta</label><input id="opportunity-to-filter" type="date" value="${esc(filters.to)}" /></div></div></section>
    <section class="pipeline-layout"><div class="pipeline-board">${stages.map((stage) => `<section class="pipeline-column"><div class="pipeline-column-title"><strong>${opportunityStageLabel(stage)}</strong><span class="count-label">${grouped[stage].length}</span></div>${grouped[stage].map(opportunityCard).join('') || '<div class="empty-state">Sin oportunidades</div>'}</section>`).join('')}</div><aside class="context-pane">${selected ? `<div class="context-section profile"><div class="avatar">${esc((selected.customer?.displayName || '?').split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase())}</div><strong>${esc(selected.customer?.displayName || 'Sin cliente')}</strong><span>${esc(opportunityStageLabel(selected.stage))} · ${esc(selected.channel || 'sin canal')}</span></div><div class="context-section"><h3 class="context-title">Gestión</h3><label class="field"><span>Etapa</span><select id="selected-opportunity-stage">${['new','contacted','interested','qualified','follow_up','converted','lost'].map((stage) => `<option value="${stage}" ${selected.stage === stage ? 'selected' : ''}>${opportunityStageLabel(stage)}</option>`).join('')}</select></label><label class="field"><span>Responsable</span><select id="selected-opportunity-assignee"><option value="">Sin asignar</option>${state.operators.map((operator) => `<option value="${esc(operator.id)}" ${selected.assignedTo === operator.id ? 'selected' : ''}>${esc(operator.name)}</option>`).join('')}</select></label><label class="field"><span>Prioridad</span><select id="selected-opportunity-priority">${['low','normal','high','urgent'].map((priority) => `<option value="${priority}" ${selected.priority === priority ? 'selected' : ''}>${priority}</option>`).join('')}</select></label><label class="field"><span>Próxima acción</span><input id="selected-opportunity-next-action" value="${esc(selected.nextAction || '')}" placeholder="Qué debería ocurrir después" /></label><button class="button lime" id="save-opportunity">Guardar cambios</button><button class="button secondary" id="recover-opportunity" style="margin-top:7px">Recuperar oportunidad</button></div><div class="context-section"><h3 class="context-title">Productos consultados</h3>${(selected.productRefs || []).map((ref) => `<div class="detail-row"><span>${esc(ref.name || 'Producto')}</span><strong>${esc([ref.size, ref.color].filter(Boolean).join(' · ') || '—')}</strong></div>`).join('') || '<span class="muted">Sin productos estructurados.</span>'}</div><div class="context-section"><h3 class="context-title">Tareas</h3>${(selected.tasks || []).map((task) => `<div class="sim-note"><strong>${esc(task.title)}</strong><br><span>${task.overdue ? 'Vencida' : esc(task.status)} · ${fmtDate(task.dueAt)}</span><br><button class="button secondary" data-complete-task="${esc(task.id)}">${task.status === 'completed' ? 'Completada' : 'Marcar completa'}</button></div>`).join('') || '<span class="muted">No hay tareas.</span>'}<button class="button secondary" id="new-opportunity-task" style="margin-top:8px">＋ Crear tarea</button></div><div class="context-section"><h3 class="context-title">Conversión</h3>${selected.conversion ? `<div class="sim-note"><strong>${esc(selected.conversion.kind === 'verified' ? 'Conversión verificada' : 'Atribución estimada')}</strong><br>${esc(selected.conversion.orderId || selected.conversion.reason || '')}</div>` : '<span class="muted">Todavía no hay conversión registrada.</span>'}<button class="button secondary" id="convert-opportunity" style="margin-top:8px">Vincular pedido fixture</button></div>` : '<div class="empty-state">Elegí una oportunidad para ver su detalle.</div>'}</aside></section>`;
}

function tasksView() {
  const pending = state.tasks.filter((task) => state.taskFilter === 'all' || task.status !== 'completed');
  return `${shell('Tareas comerciales', 'Seguimientos internos, vencimientos y próximas acciones del equipo.', '<button class="button secondary" id="refresh-tasks">↻ Actualizar</button><button class="button lime" id="new-task">＋ Nueva tarea</button>')}<section class="surface"><div class="surface-header"><div><h2 class="surface-title">Pendientes</h2><p class="surface-note">Las tareas no cambian el estado de atención humana automáticamente.</p></div><select id="task-filter"><option value="open" ${state.taskFilter === 'open' ? 'selected' : ''}>Pendientes</option><option value="all" ${state.taskFilter === 'all' ? 'selected' : ''}>Todas</option></select></div><table class="data-table"><thead><tr><th>Tarea</th><th>Tipo</th><th>Responsable</th><th>Vencimiento</th><th>Estado</th><th></th></tr></thead><tbody>${pending.map((task) => `<tr><td><strong>${esc(task.title)}</strong><br><span class="muted">${esc(task.description || '')}</span></td><td>${esc(task.type)}</td><td>${esc(state.operators.find((operator) => operator.id === task.assignedTo)?.name || 'Sin asignar')}</td><td class="${task.overdue ? 'tag orange' : ''}">${task.dueAt ? fmtDate(task.dueAt) : 'Sin fecha'}</td><td>${esc(task.status)}${task.overdue ? ' · vencida' : ''}</td><td><button class="button secondary" data-complete-task="${esc(task.id)}">${task.status === 'completed' ? 'Reabrir' : 'Completar'}</button></td></tr>`).join('') || '<tr><td colspan="6">No hay tareas para mostrar.</td></tr>'}</tbody></table></section>`;
}

function automationView() {
  const metrics = state.automationMetrics || {};
  const triggerOptions = ['conversation.handoff_requested', 'message.received', 'message.sent', 'customer.activity_recorded', 'lead.created', 'lead.stage_changed', 'opportunity.created', 'opportunity.stage_changed', 'opportunity.converted', 'task.created', 'task.overdue', 'task.completed', 'order.status_changed'];
  const rules = state.automations || [];
  return `${shell('Automatizaciones', 'Reglas operativas, ejecuciones y plantillas sobre eventos persistidos.', '<button class="button secondary" id="refresh-automations">↻ Actualizar</button><button class="button lime" id="run-automation-cycle">Procesar eventos pendientes</button>')}
    <section class="metrics"><div class="metric"><span class="metric-label">Reglas activas</span><strong class="metric-value">${metrics.activeRules || 0}</strong><span class="metric-delta">${metrics.rulesTotal || 0} configuradas</span></div><div class="metric"><span class="metric-label">Ejecuciones</span><strong class="metric-value">${metrics.executionsTotal || 0}</strong><span class="metric-delta">${metrics.successfulExecutions || 0} exitosas</span></div><div class="metric"><span class="metric-label">Fallos</span><strong class="metric-value">${metrics.failedExecutions || 0}</strong><span class="metric-delta">${metrics.retries || 0} reintentos</span></div><div class="metric"><span class="metric-label">Programadas</span><strong class="metric-value">${metrics.scheduledJobs || 0}</strong><span class="metric-delta">${metrics.actionsGenerated || 0} acciones</span></div></section>
    ${state.automationTestResult ? `<section class="surface" style="margin-bottom:18px"><div class="surface-header"><div><h2 class="surface-title">Resultado de prueba</h2><p class="surface-note">Vista previa sin persistir acciones ni enviar mensajes.</p></div><span class="tag ${state.automationTestResult.status === 'completed' ? 'green' : 'orange'}">${esc(state.automationTestResult.status || 'preview')}</span></div><div class="detail-row"><span>Evento</span><strong class="mono">${esc(state.automationTestResult.eventId || 'simulado')}</strong></div><div class="stack">${(state.automationTestResult.actions || []).map((action) => `<span class="tool-chip">${esc(action.type || 'acción')} · ${action.ok === false ? 'falló' : 'válida'}</span>`).join('') || '<span class="muted">La regla no produjo acciones.</span>'}</div>${state.automationTestResult.error ? `<p class="muted" style="margin-top:10px">${esc(state.automationTestResult.error)}</p>` : ''}</section>` : ''}
    <section class="grid-2"><div class="surface"><div class="surface-header"><div><h2 class="surface-title">Reglas</h2><p class="surface-note">Cada evento se procesa una sola vez por regla.</p></div></div><div class="stack">${rules.map((rule) => `<div class="sim-note"><div style="display:flex;justify-content:space-between;gap:8px"><strong>${esc(rule.name)}</strong><span class="tag ${rule.status === 'active' ? 'green' : ''}">${esc(rule.status)}</span></div><span class="muted">${esc(rule.description || '')}</span><br><span class="mono">${esc(rule.trigger?.type || 'sin disparador')}</span><br><small>${rule.actions?.length || 0} acciones · ${rule.executions?.length || 0} ejecuciones recientes</small><div class="bubble-tools" style="margin-top:8px"><button class="button secondary" data-automation-action="${rule.status === 'active' ? 'deactivate' : 'activate'}" data-automation-id="${esc(rule.id)}">${rule.status === 'active' ? 'Desactivar' : 'Activar'}</button><button class="button secondary" data-automation-action="duplicate" data-automation-id="${esc(rule.id)}">Duplicar</button><button class="button secondary" data-automation-action="test" data-automation-id="${esc(rule.id)}">Probar</button>${rule.createdBy !== 'system' ? `<button class="button secondary" data-delete-automation="${esc(rule.id)}">Eliminar</button>` : ''}</div></div>`).join('') || '<span class="muted">No hay reglas configuradas.</span>'}</div></div>
      <div class="surface"><div class="surface-header"><div><h2 class="surface-title">Nueva regla</h2><p class="surface-note">Editor estructurado local, sin prompts ni dependencias externas.</p></div></div><div class="form-grid"><div class="field full"><label>Nombre</label><input id="automation-name" placeholder="Ej. Avisar consulta escalada" /></div><div class="field full"><label>Disparador</label><select id="automation-trigger">${triggerOptions.map((item) => `<option value="${item}">${item}</option>`).join('')}</select></div><div class="field full"><label>Descripción</label><input id="automation-description" placeholder="Qué resuelve esta regla" /></div><div class="field full"><label>Condiciones JSON</label><textarea id="automation-conditions" placeholder='[{"field":"event.to","operator":"equals","value":"qualified"}]'>[]</textarea></div><div class="field full"><label>Acciones JSON</label><textarea id="automation-actions" placeholder='[{"type":"create_alert","title":"Revisar","message":"Hay una consulta pendiente"}]'>[{"type":"create_alert","title":"Revisar automatización","message":"La regla produjo una acción interna."}]</textarea></div><div class="field"><label>Demora en ms</label><input id="automation-delay" type="number" min="0" value="0" /></div><div class="field"><label>Estado inicial</label><select id="automation-status"><option value="inactive">Inactiva</option><option value="active">Activa</option></select></div></div><button class="button lime" id="create-automation" style="margin-top:12px">Guardar regla</button></div></section>
    <section class="grid-2" style="margin-top:18px"><div class="surface"><div class="surface-header"><div><h2 class="surface-title">Ejecuciones recientes</h2><p class="surface-note">Origen, estado y efectos trazables.</p></div></div><div class="stack">${(state.automationExecutions || []).slice(0, 12).map((execution) => `<div class="sim-note"><strong>${esc(execution.status)}</strong> · <span class="mono">${esc(execution.ruleId)}</span><br><span class="muted">Evento ${esc(execution.eventId)} · ${esc(execution.error || `${execution.actions?.length || 0} acciones`)}</span></div>`).join('') || '<span class="muted">Todavía no hay ejecuciones.</span>'}</div></div><div class="surface"><div class="surface-header"><div><h2 class="surface-title">Plantillas</h2><p class="surface-note">Las variables faltantes bloquean el envío.</p></div></div><div class="stack">${(state.messageTemplates || []).map((template) => `<div class="sim-note"><strong>${esc(template.name)}</strong><br><span class="mono">${esc(template.channel)} · v${template.version} · ${esc(template.status)}</span><br>${esc(template.content)}</div>`).join('') || '<span class="muted">No hay plantillas.</span>'}</div><div class="form-grid" style="margin-top:12px"><div class="field"><label>Nombre</label><input id="template-name" placeholder="Nueva plantilla" /></div><div class="field"><label>Canal</label><select id="template-channel"><option value="simulator">Simulador</option><option value="internal">Interna</option></select></div><div class="field full"><label>Contenido</label><textarea id="template-content" placeholder="Hola {{customer.first_name}}"></textarea></div></div><button class="button secondary" id="create-template" style="margin-top:10px">Guardar plantilla</button></div></section>`;
}

function playgroundView() {
  const p = state.playground; const scenarios = state.playgroundScenarios || []; const messages = p.messages || [];
  return `${shell('Playground', 'Probá el motor real sin enviar mensajes a ningún canal externo.', '<button class="button secondary" id="playground-new">Nueva sesión</button><button class="button secondary" id="playground-evaluate">Evaluar escenario</button><button class="button lime" id="playground-save">Guardar escenario</button>')}
    <section class="surface" style="margin-bottom:18px"><div class="form-grid"><div class="field"><label>Cliente simulado</label><input id="playground-name" value="${esc(p.name)}" /></div><div class="field"><label>Canal simulado</label><select id="playground-channel"><option value="whatsapp" ${p.channel === 'whatsapp' ? 'selected' : ''}>WhatsApp</option><option value="instagram" ${p.channel === 'instagram' ? 'selected' : ''}>Instagram Direct</option><option value="messenger" ${p.channel === 'messenger' ? 'selected' : ''}>Facebook Messenger</option><option value="webchat" ${p.channel === 'webchat' ? 'selected' : ''}>Widget web</option></select></div><div class="field"><label>Escenario guardado</label><select id="playground-scenario"><option value="">Elegir escenario…</option>${scenarios.map((scenario) => `<option value="${esc(scenario.id)}">${esc(scenario.name)}</option>`).join('')}</select></div><div class="field"><label>Sesión</label><strong class="mono" style="padding-top:10px">${esc(p.sessionId)}</strong></div></div></section>
    <section class="playground"><div class="surface" style="padding:0;overflow:hidden"><div class="conversation-header"><div class="contact-heading"><div class="avatar">HF</div><div><strong>${esc(p.name)}</strong><span>${esc(channelLabel(p.channel))} · sesión local aislada</span></div></div><span class="tag green">OFFLINE</span></div><div class="messages" id="playground-messages">${messages.length ? messages.map(messageBubble).join('') : '<div class="date-divider">SESIÓN NUEVA</div><div class="empty-state">Escribí una consulta para iniciar la prueba.</div>'}</div><div class="composer"><textarea id="playground-input" placeholder="Ej: ¿Qué opciones bordó tienen en talle M?"></textarea><button class="button lime" id="playground-send">Ejecutar</button></div></div><aside class="surface"><div class="surface-header"><div><h2 class="surface-title">Inspector</h2><p class="surface-note">Evidencia de la última respuesta</p></div></div><div class="sim-note">Usa el mismo agente, memoria, herramientas, validación y outbox que los canales reales. La entrega queda simulada.</div><div class="detail-row"><span>Proveedor</span><strong id="inspector-provider">${esc(messages.at(-1)?.provider || '—')}</strong></div><div class="detail-row"><span>Latencia</span><strong id="inspector-latency">${messages.at(-1)?.latencyMs ? `${messages.at(-1).latencyMs} ms` : '—'}</strong></div><div class="detail-row"><span>Contexto</span><strong id="inspector-context">${messages.at(-1)?.toolCalls?.length || 0} herramientas</strong></div><div class="detail-row"><span>Estado</span><strong>${messages.at(-1)?.status || 'listo'}</strong></div><hr style="border:0;border-top:1px solid var(--line);margin:18px 0"><h3 class="context-title">Herramientas y fuentes</h3><div id="inspector-tools" class="stack">${(messages.at(-1)?.toolCalls || []).map((tool) => `<span class="tool-chip">✓ ${esc(tool.name)} · ${esc(tool.status)}</span>`).join('') || '<span class="muted" style="font-size:11px">Esperando una ejecución…</span>'}</div><hr style="border:0;border-top:1px solid var(--line);margin:18px 0"><h3 class="context-title">Feedback de calidad</h3><div class="stack"><span class="muted" style="font-size:11px">Marcá una respuesta problemática desde la conversación para dejar una corrección reutilizable.</span>${state.feedback.slice(0, 3).map((item) => `<div class="sim-note"><strong>${esc(item.category)}</strong><br>${esc(item.note || item.correction || 'Sin nota')}</div>`).join('')}</div></aside></section>`;
}

function semanticStatusLabel(status) { return ({ verified: 'Verificado', declared: 'Declarado', visual_observation: 'Observación visual', inferred: 'Inferido', unknown: 'Pendiente', rejected: 'Rechazado' }[status] || status || 'Pendiente'); }
function semanticValue(attribute) {
  if (!attribute || attribute.value === null || attribute.value === undefined || attribute.value === '') return '—';
  return typeof attribute.value === 'object' ? JSON.stringify(attribute.value) : String(attribute.value);
}
function semanticView() {
  const metrics = state.semanticMetrics || {};
  const records = state.semanticCatalog || [];
  const selected = state.selectedSemantic || records.find((item) => item.id === state.selectedSemanticId);
  const categories = [...new Set(records.map((item) => item.category).filter(Boolean))].sort();
  const families = [...new Set(records.map((item) => item.family).filter(Boolean))].sort();
  const attributes = selected?.attributes || {};
  const rows = Object.entries(attributes).map(([key, attribute]) => `<tr><td><strong>${esc(key)}</strong></td><td><input class="semantic-attribute-value" data-semantic-attribute="${esc(key)}" value="${esc(semanticValue(attribute) === '—' ? '' : semanticValue(attribute))}" /></td><td><select class="semantic-attribute-status" data-semantic-attribute="${esc(key)}">${['verified', 'declared', 'visual_observation', 'inferred', 'unknown', 'rejected'].map((status) => `<option value="${status}" ${attribute?.status === status ? 'selected' : ''}>${semanticStatusLabel(status)}</option>`).join('')}</select></td><td class="muted">${esc((attribute?.evidence || []).join(', ') || 'Sin evidencia registrada')}</td></tr>`).join('');
  return `${shell('Catálogo semántico', 'Atributos comerciales, evidencia y revisión humana sin inventar propiedades técnicas.', '<button class="button secondary" id="refresh-semantic">↻ Actualizar</button><button class="button lime" id="semantic-export">Exportar catálogo</button>')}
    <section class="metrics"><div class="metric"><span class="metric-label">Productos semánticos</span><strong class="metric-value">${metrics.products || 0}</strong><span class="metric-delta">${metrics.families || 0} familias</span></div><div class="metric"><span class="metric-label">Cobertura conocida</span><strong class="metric-value">${metrics.coveragePercent || 0}%</strong><span class="metric-delta">de atributos</span></div><div class="metric"><span class="metric-label">Pendientes</span><strong class="metric-value">${metrics.pendingReview || 0}</strong><span class="metric-delta">para revisión</span></div><div class="metric"><span class="metric-label">Fuente</span><strong class="metric-value" style="font-size:16px">${metrics.source ? 'Auditoría local' : 'Local'}</strong><span class="metric-delta">determinista</span></div></section>
    <section class="grid-2"><div class="surface"><div class="surface-header"><div><h2 class="surface-title">Explorar productos</h2><p class="surface-note">Las afirmaciones técnicas pendientes se mantienen como desconocidas.</p></div></div><div class="form-grid"><div class="field full"><label>Buscar</label><input id="semantic-search" value="${esc(state.semanticSearch)}" placeholder="Producto, SKU, familia o categoría" /></div><div class="field"><label>Categoría</label><select id="semantic-category"><option value="">Todas</option>${categories.map((value) => `<option value="${esc(value)}" ${state.semanticCategory === value ? 'selected' : ''}>${esc(value)}</option>`).join('')}</select></div><div class="field"><label>Familia</label><select id="semantic-family"><option value="">Todas</option>${families.map((value) => `<option value="${esc(value)}" ${state.semanticFamily === value ? 'selected' : ''}>${esc(value)}</option>`).join('')}</select></div><div class="field full"><label>Estado de atributo</label><select id="semantic-status"><option value="">Cualquier estado</option>${['verified', 'declared', 'visual_observation', 'inferred', 'unknown', 'rejected'].map((value) => `<option value="${value}" ${state.semanticStatus === value ? 'selected' : ''}>${semanticStatusLabel(value)}</option>`).join('')}</select></div></div><div class="stack" style="margin-top:16px;max-height:560px;overflow:auto">${records.map((item) => `<button class="semantic-product-row ${selected?.id === item.id ? 'selected' : ''}" data-semantic-id="${esc(item.id)}" type="button"><span><strong>${esc(item.name)}</strong><small>${esc(item.family || item.category || 'Sin familia')} · ${esc(item.sku || `ID ${item.productId}`)}</small></span><span class="tag ${item.reviewStatus === 'verified' ? 'green' : ''}">${semanticStatusLabel(item.reviewStatus === 'verified' ? 'verified' : 'unknown')}</span></button>`).join('') || '<span class="muted">No hay productos para estos filtros.</span>'}</div></div>
      <div class="surface">${selected ? `<div class="surface-header"><div><h2 class="surface-title">${esc(selected.name)}</h2><p class="surface-note">${esc(selected.family || selected.category || 'Sin clasificación')} · ${esc(selected.sku || `Producto ${selected.productId}`)}</p></div><span class="tag ${selected.source === 'semantic_audit' ? 'green' : ''}">${esc(selected.source === 'semantic_audit' ? 'Snapshot auditado' : 'Catálogo local')}</span></div><div class="detail-row"><span>URL canónica</span><strong>${selected.canonicalUrl ? `<a href="${esc(selected.canonicalUrl)}" target="_blank" rel="noreferrer">Abrir producto</a>` : '—'}</strong></div><div class="detail-row"><span>Observación visual</span><strong>${esc(selected.visualObservation || 'No disponible')}</strong></div><div class="sim-note">Guardá únicamente información respaldada. Precio, stock y variantes disponibles se consultan en WooCommerce en vivo y no forman parte de este índice semántico.</div><div class="table-surface"><table class="data-table"><thead><tr><th>Atributo</th><th>Valor</th><th>Estado</th><th>Evidencia</th></tr></thead><tbody>${rows}</tbody></table></div><div class="form-actions"><button class="button secondary" id="semantic-reject">Marcar revisión</button><button class="button lime" id="semantic-save">Guardar atributos</button></div><h3 class="context-title" style="margin-top:22px">Historial</h3><div class="stack">${(selected.history || []).slice(-6).reverse().map((entry) => `<div class="sim-note"><strong>${esc(entry.attribute)}</strong> · ${fmtDate(entry.createdAt)}<br><span class="muted">${esc(entry.actor || 'dashboard')} · cambio registrado</span></div>`).join('') || '<span class="muted">Sin cambios humanos todavía.</span>'}</div>` : '<div class="empty-state">Elegí un producto para revisar sus atributos.</div>'}</div></section>
    <section class="surface" style="margin-top:18px"><div class="surface-header"><div><h2 class="surface-title">Sinónimos y lenguaje comercial</h2><p class="surface-note">Normalización determinista para que el cliente no tenga que usar el nombre exacto del catálogo.</p></div></div><div class="form-grid"><div class="field"><label>Atributo</label><input id="semantic-synonym-attribute" placeholder="fit, category, use…" /></div><div class="field"><label>Valor normalizado</label><input id="semantic-synonym-value" placeholder="tight" /></div><div class="field full"><label>Términos separados por coma</label><input id="semantic-synonym-terms" placeholder="apretadito, ceñido, al cuerpo" /></div></div><div class="form-actions"><button class="button lime" id="semantic-save-synonym">Guardar sinónimo</button></div><div class="bubble-tools" style="margin-top:14px">${(state.semanticSynonyms || []).slice(0, 30).map((item) => `<span class="tool-chip">${esc(item.attribute)}: ${esc(item.normalizedValue)} ← ${esc((item.terms || []).join(', '))}</span>`).join('') || '<span class="muted">Sin sinónimos configurados.</span>'}</div></section>`;
}

function commerceView() {
  const sync = state.commerceSync || {};
  const integrity = state.commerceIntegrity || {};
  const execution = state.selectedCommerceExecution;
  return `${shell('Operación comercial', 'WooCommerce, envíos, CRM y automatizaciones conectados para pruebas locales.', '<button class="button secondary" id="refresh-commerce">↻ Actualizar</button>')}
    <section class="metrics"><div class="metric"><span class="metric-label">Productos sincronizados</span><strong class="metric-value">${sync.products || 0}</strong><span class="metric-delta">WooCommerce local</span></div><div class="metric"><span class="metric-label">Variantes</span><strong class="metric-value">${sync.variations || 0}</strong><span class="metric-delta">talle y color</span></div><div class="metric"><span class="metric-label">Reglas de envío</span><strong class="metric-value">${state.shippingMetrics?.activeRules || 0}</strong><span class="metric-delta">estimación local</span></div><div class="metric"><span class="metric-label">Integridad</span><strong class="metric-value" style="font-size:20px">${integrity.ok === false ? 'Revisar' : 'OK'}</strong><span class="metric-delta">${integrity.semanticTotal || 0} registros semánticos</span></div></section>
    <section class="grid-2"><div class="surface"><div class="surface-header"><div><h2 class="surface-title">Sincronización WooCommerce</h2><p class="surface-note">Lectura externa explícita o fixtures aislados. No se escriben pedidos ni productos.</p></div><span class="tag green">${sync.configured ? 'Configurado' : 'Fixture local'}</span></div><div class="detail-row"><span>Última ejecución</span><strong>${sync.lastRun ? `${esc(sync.lastRun.status)} · ${fmtDate(sync.lastRun.completedAt || sync.lastRun.startedAt)}` : 'Sin ejecución'}</strong></div><div class="detail-row"><span>Categorías / atributos</span><strong>${sync.categories || 0} / ${sync.attributes || 0}</strong></div><div class="detail-row"><span>Clientes / pedidos</span><strong>${sync.customers || 0} / ${sync.orders || 0}</strong></div><div class="sim-note" style="margin-top:14px">La fuente dinámica de WooCommerce se mantiene separada del catálogo semántico validado y del CRM. ${integrity.orphanVariations?.length ? `Hay ${integrity.orphanVariations.length} variantes huérfanas para revisar.` : 'No hay variantes huérfanas.'}</div></div><div class="surface"><div class="surface-header"><div><h2 class="surface-title">Integridad del catálogo</h2><p class="surface-note">Los registros extra no se eliminan automáticamente.</p></div><span class="tag ${integrity.ok === false ? 'orange' : 'green'}">${integrity.ok === false ? 'Revisión necesaria' : 'Consistente'}</span></div><div class="stack">${(integrity.localRecords || []).map((item) => `<div class="sim-note"><strong>${esc(item.name)}</strong><br><span class="muted">${esc(item.id)} · ${esc(item.reason)}</span></div>`).join('') || '<span class="muted">No hay registros locales adicionales.</span>'}</div></div></section>
    <section class="surface" style="margin-top:18px"><div class="surface-header"><div><h2 class="surface-title">Tarifas de envío</h2><p class="surface-note">Importá JSON de reglas respaldadas. El resultado es estimado y WooCommerce conserva el importe final.</p></div><span class="tag">${state.shippingMetrics?.quotes || 0} cotizaciones</span></div><div class="form-grid"><div class="field full"><label>Reglas JSON locales</label><textarea id="shipping-rules-json" placeholder='[{"id":"caba","province":"CABA","amount":5303}]'></textarea></div></div><div class="form-actions"><button class="button lime" id="shipping-import">Importar reglas</button></div><div class="table-surface" style="margin-top:14px"><table class="data-table"><thead><tr><th>Provincia</th><th>Método</th><th>Importe</th><th>Fuente</th></tr></thead><tbody>${state.shippingRules.slice(0, 20).map((rule) => `<tr><td>${esc(rule.province || 'General')}</td><td>${esc(rule.method)}</td><td>${rule.amount == null ? '—' : money(rule.amount)}</td><td class="muted">${esc(rule.source)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Sin tarifas importadas.</td></tr>'}</tbody></table></div></section>
    <section class="surface" style="margin-top:18px"><div class="surface-header"><div><h2 class="surface-title">Recorridos integrales A–G</h2><p class="surface-note">Playground local: sin WhatsApp, Meta, llamadas reales ni envíos externos.</p></div></div><div class="stack">${state.commerceWorkflows.map((item) => `<div class="sim-note" style="display:flex;align-items:center;gap:12px;justify-content:space-between"><span><strong>${esc(item.id)} · ${esc(item.name)}</strong><br><span class="muted">${esc(item.description)}</span></span><button class="button secondary" data-commerce-workflow="${esc(item.id)}">Ejecutar</button></div>`).join('')}</div></section>
    ${execution ? `<section class="surface" style="margin-top:18px"><div class="surface-header"><div><h2 class="surface-title">Último diagnóstico</h2><p class="surface-note">${esc(execution.workflow?.name || '')} · ${execution.durationMs || 0} ms · ${esc(execution.status)}</p></div><button class="button secondary" id="commerce-export">Exportar JSON</button></div><div class="stack">${(execution.trace || []).map((item) => `<div class="sim-note"><strong>Paso ${item.step} · ${esc(item.service)}</strong><br><span class="muted">${esc(typeof item.input === 'string' ? item.input : JSON.stringify(item.input || {}))}</span><br>${esc(typeof item.output === 'string' ? item.output : JSON.stringify(item.output || {}))}<br><small>${item.durationMs || 0} ms · ${esc(item.status)}</small></div>`).join('')}</div></section>` : ''}`;
}

function settingsView() {
  const s = state.settings || {}; const versions = state.settingsHistory || [];
  const input = (key, label, full = false) => `<div class="field ${full ? 'full' : ''}"><label>${label}</label><input id="setting-${key}" value="${esc(s[key] || '')}" /></div>`;
  return `${shell('Configuración del asistente', 'Administrá el comportamiento activo y probalo sin afectar producción.', '<button class="button secondary" id="save-settings-draft">Guardar versión de prueba</button><button class="button lime" id="save-settings">Activar configuración</button>')}
    <section class="surface"><div class="surface-header"><div><h2 class="surface-title">Perfil conversacional</h2><p class="surface-note">Los cambios activos se usan en el motor local; las pruebas se pueden guardar sin activarlas.</p></div><span class="tag green">${s.activeVersionId ? 'Versión activa' : 'Configuración actual'}</span></div><div class="form-grid">${input('assistantName','Nombre del asistente')}${input('model','Modelo')}${input('identity','Identidad comercial',true)}${input('tone','Tono')}${input('formality','Nivel de formalidad')}${input('responseLength','Extensión de respuestas')}${input('emojiUsage','Uso de emojis')}${input('vocabulary','Vocabulario',true)}${input('ambiguityHandling','Preguntas ambiguas',true)}${input('recommendationCriteria','Criterios de recomendación',true)}${input('outOfContext','Fuera de contexto',true)}${input('humanHandoff','Derivación humana',true)}${input('errorHandling','Errores',true)}${input('brandContext','Contexto de marca',true)}<div class="field full"><label>Personalidad</label><textarea id="setting-personality">${esc(s.personality || '')}</textarea></div><div class="field full"><label>Instrucciones comerciales</label><textarea id="setting-instructions">${esc(s.instructions || '')}</textarea></div>${input('businessHours','Horario de atención')}${input('handoffRules','Regla de derivación')}<div class="field full"><label class="check-row"><input type="checkbox" id="setting-showTypingIndicator" ${s.showTypingIndicator !== false ? 'checked' : ''} /> Mostrar indicador de escritura de WhatsApp</label></div></div><div class="form-actions"><span class="muted" style="font-size:10px;margin-right:auto;align-self:center">Las credenciales y secretos no son editables desde este panel.</span><button class="button secondary" id="settings-preview">Probar una respuesta</button></div></section>
    <section class="grid-2" style="margin-top:18px"><div class="surface"><div class="surface-header"><div><h2 class="surface-title">Vista previa</h2><p class="surface-note">Ejecuta el motor local con el texto y perfil actual.</p></div></div><textarea id="settings-preview-input" placeholder="Ej: Estoy buscando una calza negra en talle M"></textarea><div class="sim-note" id="settings-preview-output" style="margin-top:12px">Todavía no hay una vista previa.</div><hr style="border:0;border-top:1px solid var(--line);margin:18px 0"><h3 class="context-title">Comparación A/B local</h3><textarea id="settings-compare-input" placeholder="Texto para comparar la versión activa con este borrador"></textarea><button class="button secondary" id="settings-compare" style="margin-top:8px">Comparar activa vs. borrador</button><div class="stack" id="settings-compare-output" style="margin-top:10px"></div></div><div class="surface"><div class="surface-header"><div><h2 class="surface-title">Versiones y restauración</h2><p class="surface-note">Las versiones de prueba no cambian el perfil activo.</p></div></div><div class="stack">${versions.length ? versions.map((version) => `<div class="sim-note"><strong>${esc(version.label)}</strong><br><span class="muted">${version.status === 'active' ? 'Activa' : 'Prueba'} · ${fmtDate(version.createdAt)}</span><br>${version.status !== 'active' ? `<button class="button secondary" data-restore-settings="${esc(version.id)}" style="margin-top:7px">Activar esta versión</button>` : ''}</div>`).join('') : '<span class="muted">No hay versiones guardadas todavía.</span>'}</div></div></section>`;
}

function whatsappView() { const w = state.whatsapp || {}; const channel = state.channels.find((item) => item.id === 'whatsapp') || {}; const active = channel.automationEnabled !== false; const statusClass = w.connectionStatus === 'connected' ? 'green' : w.connectionStatus === 'error' ? 'orange' : ''; const stamp = (value) => value ? new Date(value).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '—'; return `${shell('Canal WhatsApp', 'Diagnóstico de la conexión real sin exponer secretos.', `<button class="channel-toggle ${active ? 'is-on' : 'is-off'}" data-channel-action="${active ? 'pause' : 'resume'}" data-channel-id="whatsapp"><span class="channel-toggle-light"></span>BOT ${active ? 'ENCENDIDO' : 'PAUSADO'}</button><button class="button secondary" id="refresh-whatsapp">↻ Actualizar</button><button class="button lime" id="test-whatsapp">Probar conexión</button>`)}<section class="surface channel-control-banner"><div><span class="eyebrow">CONTROL DEL ASISTENTE</span><h2>${active ? 'Bot encendido' : 'Bot pausado'}</h2><p>${active ? 'Responde mensajes nuevos. La recepción y el guardado permanecen activos.' : 'No responde automáticamente. Los mensajes siguen entrando y quedan disponibles para atención humana.'}</p></div><button class="channel-toggle ${active ? 'is-on' : 'is-off'}" data-channel-action="${active ? 'pause' : 'resume'}" data-channel-id="whatsapp"><span class="channel-toggle-light"></span>${active ? 'Pausar bot' : 'Encender bot'}</button></div></section><section class="metrics"><div class="metric"><span class="metric-label">Modo</span><strong class="metric-value" style="font-size:21px">${w.mode === 'whatsapp_real' ? 'WhatsApp real' : 'Simulador'}</strong><span class="metric-delta">${w.aiProvider || 'mock'}</span></div><div class="metric"><span class="metric-label">Estado Meta</span><strong class="metric-value" style="font-size:21px">${w.connectionStatus || '—'}</strong><span class="metric-delta ${statusClass}">${w.aiConfigured ? 'IA lista' : 'IA pendiente'}</span></div><div class="metric"><span class="metric-label">Último mensaje recibido</span><strong class="metric-value" style="font-size:18px">${stamp(w.lastReceivedMessageAt)}</strong></div><div class="metric"><span class="metric-label">Último mensaje enviado</span><strong class="metric-value" style="font-size:18px">${stamp(w.lastMessageSentAt)}</strong></div></section><section class="grid-2"><div class="surface"><div class="surface-header"><div><h2 class="surface-title">Configuración técnica</h2><p class="surface-note">Valores públicos o enmascarados</p></div><span class="tag ${statusClass}">${w.connectionStatus || 'no configurado'}</span></div><div class="detail-row"><span>Access Token</span><strong class="mono">${esc(w.accessToken || 'No configurado')}</strong></div><div class="detail-row"><span>Phone Number ID</span><strong class="mono">${esc(w.phoneNumberId || 'No configurado')}</strong></div><div class="detail-row"><span>WABA ID</span><strong class="mono">${esc(w.businessAccountId || 'No configurado')}</strong></div><div class="detail-row"><span>Graph API</span><strong class="mono">${esc(w.graphApiVersion || '—')}</strong></div><div class="detail-row"><span>Webhook público</span><strong class="mono">${esc(w.webhookUrl || '/webhooks/whatsapp')}</strong></div><div class="detail-row"><span>Verify token</span><strong>${w.verifyTokenConfigured ? 'Configurado localmente' : 'Pendiente'}</strong></div><div class="detail-row"><span>Último status Meta</span><strong>${stamp(w.lastStatusAt)}</strong></div>${w.lastError ? `<div class="sim-note" style="background:#fff0e6;border-color:#f2d2bc;color:#8e5b37;margin-top:18px">${esc(w.lastError.message || 'Error de Meta')}</div>` : ''}</div><div class="surface"><div class="surface-header"><div><h2 class="surface-title">Checklist de activación</h2><p class="surface-note">Siguiente paso manual en Meta Developers</p></div></div><div class="activity-list"><div class="activity"><i class="activity-dot" style="background:${w.phoneNumberId ? 'var(--green)' : 'var(--orange)'}"></i><div class="activity-copy"><strong>Credenciales locales</strong><span class="activity-time">${w.phoneNumberId ? 'Phone Number ID presente' : 'Completar .env.local'}</span></div></div><div class="activity"><i class="activity-dot" style="background:var(--orange)"></i><div class="activity-copy"><strong>Webhook de aplicación</strong><span class="activity-time">Suscribir campo messages a la WABA</span></div></div><div class="activity"><i class="activity-dot" style="background:var(--orange)"></i><div class="activity-copy"><strong>Destinatario de prueba</strong><span class="activity-time">Autorizar tu número en WhatsApp &gt; API Setup</span></div></div><div class="activity"><i class="activity-dot" style="background:${w.aiConfigured ? 'var(--green)' : 'var(--orange)'}"></i><div class="activity-copy"><strong>Proveedor IA</strong><span class="activity-time">${w.aiConfigured ? `Configurado: ${esc(w.aiProvider)}` : 'Falta OPENAI_API_KEY si usás OpenAI'}</span></div></div></div><div class="sim-note" style="margin-top:19px">El túnel público debe apuntar al puerto webhook-only <span class="mono">3031</span>. El dashboard continúa en <span class="mono">3030</span> y sus APIs requieren autenticación.</div></div></section>`; }

function channelsView() { return `${shell('Canales', 'Cada origen tiene identidad, credenciales y políticas independientes.', '<button class="button secondary" data-view="inbox">Ver bandeja unificada</button>')}<section class="grid-2">${state.channels.map((channel) => `<div class="surface"><div class="surface-header"><div><h2 class="surface-title">${esc(channel.label)}</h2><p class="surface-note">${esc(channel.description || channel.kind)}</p></div><span class="tag ${channel.status === 'active' ? 'green' : 'orange'}">${esc(channel.status)}</span></div><div class="detail-row"><span>Identificador</span><strong class="mono">${esc(channel.id)}</strong></div><div class="detail-row"><span>Webhook</span><strong>${esc(channel.webhookPath || 'No configurado')}</strong></div><h3 class="context-title" style="margin-top:18px">Capacidades</h3><div class="bubble-tools">${(channel.capabilities || []).map((capability) => `<span class="tool-chip">${esc(capability)}</span>`).join('')}</div>${channel.id === 'whatsapp' ? '<button class="button lime" style="margin-top:17px" data-view="whatsapp">Abrir diagnóstico</button>' : '<p class="muted" style="font-size:11px;margin:17px 0 0">Adapter preparado; no se procesan mensajes todavía.</p>'}</div>`).join('')}</section>`; }

function channelDetailView(channelId) {
  const channel = state.channels.find((item) => item.id === channelId) || { id: channelId, label: channelLabel(channelId), diagnostics: {}, capabilities: [] };
  const diagnostics = channel.diagnostics || {};
  const active = channel.automationEnabled !== false;
  const requirements = {
    whatsapp: 'Callback /webhooks/whatsapp, App Secret, Verify Token, Phone Number ID, WABA y Access Token de Meta.',
    instagram: 'Callback /webhooks/instagram, cuenta de Instagram profesional, token y permisos propios del canal.',
    messenger: 'Callback /webhooks/messenger, página, Page Access Token y permisos propios del canal.',
    webchat: 'Orígenes permitidos y el widget del sitio. No comparte credenciales ni identidad con Meta.',
  }[channelId] || 'Configuración independiente del canal.';
  const stamp = (value) => value ? new Date(value).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
  return `${shell(`Canal ${esc(channel.label)}`, 'Recepción, automatización y salud del canal en una vista independiente.', `<button class="channel-toggle ${active ? 'is-on' : 'is-off'}" data-channel-action="${active ? 'pause' : 'resume'}" data-channel-id="${esc(channel.id)}"><span class="channel-toggle-light"></span>BOT ${active ? 'ENCENDIDO' : 'PAUSADO'}</button><button class="button secondary" data-view="channels">← Todos los canales</button><button class="button secondary" data-channel-action="test" data-channel-id="` + esc(channel.id) + `">Comprobar conexión</button>`)}
    <section class="metrics"><div class="metric"><span class="metric-label">Conexión</span><strong class="metric-value" style="font-size:21px">${esc(channelConnectionLabel(channel.connectionStatus))}</strong><span class="metric-delta">${diagnostics.authenticated ? 'Autenticada' : 'Sin comprobación'}</span></div><div class="metric"><span class="metric-label">Automatización</span><strong class="metric-value" style="font-size:21px">${active ? 'Activa' : 'Pausada'}</strong><span class="metric-delta">La recepción permanece activa</span></div><div class="metric"><span class="metric-label">Conversaciones activas</span><strong class="metric-value">${channel.activeConversations || 0}</strong></div><div class="metric"><span class="metric-label">Pendientes</span><strong class="metric-value">${channel.pendingConversations || 0}</strong><span class="metric-delta">Atención humana o derivación</span></div></section>
    <section class="grid-2"><div class="surface"><div class="surface-header"><div><h2 class="surface-title">Control del canal</h2><p class="surface-note">Pausar solo detiene respuestas automáticas; los mensajes entrantes siguen guardándose.</p></div><span class="tag ${active ? 'green' : 'orange'}">${active ? 'Bot encendido' : 'Bot pausado'}</span></div><div class="detail-row"><span>Identificador</span><strong class="mono">${esc(channel.id)}</strong></div><div class="detail-row"><span>Ruta pública</span><strong class="mono">${esc(channel.webhookPath || 'No configurado')}</strong></div><div class="detail-row"><span>Último evento</span><strong>${stamp(diagnostics.lastEventAt || diagnostics.lastReceivedMessageAt)}</strong></div><div class="detail-row"><span>Último envío</span><strong>${stamp(diagnostics.lastMessageSentAt)}</strong></div><div class="stack" style="margin-top:18px"><button class="channel-toggle ${active ? 'is-on' : 'is-off'}" data-channel-action="${active ? 'pause' : 'resume'}" data-channel-id="${esc(channel.id)}"><span class="channel-toggle-light"></span>${active ? 'Pausar bot' : 'Encender bot'}</button><button class="button secondary" data-view="inbox">Abrir bandeja unificada</button></div></div><div class="surface"><div class="surface-header"><div><h2 class="surface-title">Requisitos independientes</h2><p class="surface-note">Este canal no toma credenciales ni identidad de otro canal.</p></div></div><p class="muted" style="line-height:1.6">${esc(requirements)}</p><h3 class="context-title" style="margin-top:18px">Capacidades</h3><div class="bubble-tools">${(channel.capabilities || []).map((item) => `<span class="tool-chip">${esc(item)}</span>`).join('') || '<span class="muted">Sin capacidades declaradas.</span>'}</div>${diagnostics.lastError ? `<div class="sim-note" style="margin-top:18px;background:#fff0e6;border-color:#f2d2bc;color:#8e5b37"><strong>Último error</strong><br>${esc(diagnostics.lastError.message || diagnostics.lastError)}</div>` : ''}</div></section>`;
}

function captureMessageViewport() {
  const element = $('#messages');
  if (!element || state.view !== 'inbox' || !state.selectedId) return null;
  const remaining = element.scrollHeight - element.scrollTop - element.clientHeight;
  const snapshot = { conversationId: state.selectedId, scrollTop: element.scrollTop, stickToBottom: remaining < 96, messageCount: state.selectedConversation?.messages?.length || 0 };
  state.messageView = { ...state.messageView, ...snapshot };
  return snapshot;
}

function updateMessageIndicator() {
  const indicator = $('#new-messages-indicator');
  if (!indicator) return;
  const unread = Number(state.messageView.unread || 0);
  indicator.hidden = unread < 1;
  indicator.textContent = unread > 1 ? `${unread} mensajes nuevos · bajar` : 'Mensaje nuevo · bajar';
}

function scheduleMessageViewport(snapshot = null) {
  const expectedConversationId = state.selectedId;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const element = $('#messages');
    if (!element || state.view !== 'inbox' || state.selectedId !== expectedConversationId) return;
    const view = state.messageView;
    const currentCount = state.selectedConversation?.messages?.length || 0;
    const isSameConversation = snapshot?.conversationId === expectedConversationId;
    const messageDelta = isSameConversation ? Math.max(0, currentCount - Number(snapshot.messageCount || 0)) : 0;
    if (view.forceScroll || !isSameConversation || snapshot?.stickToBottom !== false) {
      element.scrollTop = element.scrollHeight;
      state.messageView = { ...view, conversationId: expectedConversationId, stickToBottom: true, scrollTop: element.scrollTop, messageCount: currentCount, unread: 0, forceScroll: false };
    } else {
      element.scrollTop = Math.min(Number(snapshot.scrollTop || 0), Math.max(0, element.scrollHeight - element.clientHeight));
      state.messageView = { ...view, conversationId: expectedConversationId, stickToBottom: false, scrollTop: element.scrollTop, messageCount: currentCount, unread: Number(view.unread || 0) + messageDelta, forceScroll: false };
    }
    updateMessageIndicator();
  }));
}

function bindMessagesScroll() {
  const element = $('#messages');
  if (!element || element.dataset.scrollBound === 'true') return;
  element.dataset.scrollBound = 'true';
  element.addEventListener('scroll', () => {
    const remaining = element.scrollHeight - element.scrollTop - element.clientHeight;
    const atBottom = remaining < 96;
    state.messageView = { ...state.messageView, stickToBottom: atBottom, scrollTop: element.scrollTop, unread: atBottom ? 0 : state.messageView.unread };
    updateMessageIndicator();
  }, { passive: true });
  $('#new-messages-indicator')?.addEventListener('click', () => {
    state.messageView = { ...state.messageView, forceScroll: true, unread: 0 };
    scheduleMessageViewport({ conversationId: state.selectedId, stickToBottom: true, messageCount: state.selectedConversation?.messages?.length || 0 });
  });
  updateMessageIndicator();
}

function render() { const main = $('#main-content'); main.innerHTML = state.view === 'overview' ? overviewView() : state.view === 'inbox' ? inboxView() : state.view === 'customers' ? customersView() : state.view === 'knowledge' ? knowledgeView() : state.view === 'semantic-catalog' ? semanticView() : state.view === 'commerce' ? commerceView() : state.view === 'leads' ? leadsView() : state.view === 'opportunities' ? opportunitiesView() : state.view === 'tasks' ? tasksView() : state.view === 'automations' ? automationView() : state.view === 'playground' ? playgroundView() : state.view === 'whatsapp' ? whatsappView() : state.view === 'channels' ? channelsView() : state.view.startsWith('channel-') ? channelDetailView(state.view.slice(8)) : settingsView(); bindView(); bindMessagesScroll(); updateChannelIndicators(); }

let viewRequestVersion = 0;

async function refresh() {
  const requestVersion = ++viewRequestVersion;
  const conversationParams = new URLSearchParams();
  if (state.metaReview) conversationParams.set('channel', 'instagram');
  if (state.channelFilter) conversationParams.set('channel', state.channelFilter);
  if (state.statusFilter) conversationParams.set('status', state.statusFilter);
  if (state.operatorFilter) conversationParams.set('operator', state.operatorFilter);
  if (state.tagFilter) conversationParams.set('tag', state.tagFilter);
  if (state.search) conversationParams.set('q', state.search);
  const conversationQuery = conversationParams.toString();
  const customerQuery = state.customerSearch ? `?q=${encodeURIComponent(state.customerSearch)}` : '';
  const semanticParams = new URLSearchParams(); if (state.semanticSearch) semanticParams.set('search', state.semanticSearch); if (state.semanticCategory) semanticParams.set('category', state.semanticCategory); if (state.semanticFamily) semanticParams.set('family', state.semanticFamily); if (state.semanticStatus) semanticParams.set('status', state.semanticStatus);
  const results = await Promise.allSettled([api('/overview'), api(`/conversations${conversationQuery ? `?${conversationQuery}` : ''}`), api('/customers' + customerQuery), api('/products'), api('/knowledge'), api('/leads'), api('/opportunities'), api('/tasks'), api('/commercial-metrics'), api('/automations'), api('/automation-executions'), api('/automation-metrics'), api('/automation-jobs'), api('/message-templates'), api('/settings'), api('/settings/history'), api('/playground/scenarios'), api('/alerts'), api('/feedback'), api('/whatsapp/status'), api('/channels'), api('/operators'), api('/telegram/status'), api(`/semantic-catalog${semanticParams.toString() ? `?${semanticParams}` : ''}`), api('/semantic-metrics'), api('/semantic-synonyms')]);
  if (requestVersion !== viewRequestVersion) return;
  const previous = [state.overview, state.conversations, state.customers, state.products, state.knowledge, state.leads, state.opportunities, state.tasks, state.commercialMetrics, state.automations, state.automationExecutions, state.automationMetrics, state.automationJobs, state.messageTemplates, state.settings, state.settingsHistory, state.playgroundScenarios, state.alerts, state.feedback, state.whatsapp, state.channels, state.operators, state.telegram, state.semanticCatalog, state.semanticMetrics, state.semanticSynonyms];
  const values = results.map((result, index) => result.status === 'fulfilled' ? result.value : previous[index]);
  [state.overview, state.conversations, state.customers, state.products, state.knowledge, state.leads, state.opportunities, state.tasks, state.commercialMetrics, state.automations, state.automationExecutions, state.automationMetrics, state.automationJobs, state.messageTemplates, state.settings, state.settingsHistory, state.playgroundScenarios, state.alerts, state.feedback, state.whatsapp, state.channels, state.operators, state.telegram, state.semanticCatalog, state.semanticMetrics, state.semanticSynonyms] = values;
  const failed = results.map((result, index) => result.status === 'rejected' ? ['/overview', '/conversations', '/customers', '/products', '/knowledge', '/leads', '/opportunities', '/tasks', '/commercial-metrics', '/automations', '/automation-executions', '/automation-metrics', '/automation-jobs', '/message-templates', '/settings', '/settings/history', '/playground/scenarios', '/alerts', '/feedback', '/whatsapp/status', '/channels', '/operators', '/telegram/status', '/semantic-catalog', '/semantic-metrics', '/semantic-synonyms'][index] : null).filter(Boolean);
  if (failed.length) console.warn(JSON.stringify({ event: 'dashboard_refresh_partial', failed }));
  if (state.metaReview && state.reviewConversationId && state.conversations.some((item) => item.id === state.reviewConversationId)) state.selectedId = state.reviewConversationId;
  if (!state.conversations.some((item) => item.id === state.selectedId)) state.selectedId = state.conversations[0]?.id || '';
  state.selectedConversation = state.selectedId ? normalizeConversationPayload(await api(`/conversations/${state.selectedId}`).catch(() => null)) : null;
  if (state.selectedCustomerId) state.selectedCustomer = await api(`/customers/${state.selectedCustomerId}`).catch(() => null);
  if (state.selectedOpportunityId) state.selectedOpportunity = await api(`/opportunities/${state.selectedOpportunityId}`).catch(() => null);
  const commerce = await Promise.allSettled([api('/woocommerce/sync-status'), api('/woocommerce/catalog-integrity'), api('/shipping/rules'), api('/shipping/metrics'), api('/commerce/workflows'), api('/commerce/executions')]);
  state.commerceSync = commerce[0].status === 'fulfilled' ? commerce[0].value : state.commerceSync;
  state.commerceIntegrity = commerce[1].status === 'fulfilled' ? commerce[1].value : state.commerceIntegrity;
  state.shippingRules = commerce[2].status === 'fulfilled' ? commerce[2].value : state.shippingRules;
  state.shippingMetrics = commerce[3].status === 'fulfilled' ? commerce[3].value : state.shippingMetrics;
  state.commerceWorkflows = commerce[4].status === 'fulfilled' ? commerce[4].value : state.commerceWorkflows;
  state.commerceExecutions = commerce[5].status === 'fulfilled' ? commerce[5].value : state.commerceExecutions;
  if (requestVersion !== viewRequestVersion) return;
  $('#pending-count').textContent = state.overview?.pendingHuman || 0;
  render();
}

let conversationListRequestVersion = 0;
let conversationSearchTimer = null;
async function refreshConversationList() {
  const requestVersion = ++conversationListRequestVersion;
  const params = new URLSearchParams();
  if (state.metaReview) params.set('channel', 'instagram');
  if (state.search) params.set('q', state.search);
  if (state.channelFilter) params.set('channel', state.channelFilter);
  if (state.statusFilter) params.set('status', state.statusFilter);
  if (state.operatorFilter) params.set('operator', state.operatorFilter);
  if (state.tagFilter) params.set('tag', state.tagFilter);
  try {
    const conversations = await api(`/conversations${params.toString() ? `?${params.toString()}` : ''}`);
    if (requestVersion !== conversationListRequestVersion) return;
    state.conversations = normalizeConversationList(conversations);
    if (!state.conversations.some((item) => item.id === state.selectedId)) {
      state.selectedId = state.conversations[0]?.id || '';
      state.selectedConversation = null;
      if (state.selectedId) await refreshSelectedConversation();
    }
    const list = $('#conversation-list-items');
    if (list) list.innerHTML = state.conversations.map(conversationRow).join('');
    if (!state.selectedId || !state.conversations.some((item) => item.id === state.selectedId)) { state.selectedConversation = null; render(); }
  } catch (error) {
    if (requestVersion === conversationListRequestVersion) toast(`No se pudo actualizar la bandeja: ${error.message}`);
  }
}

async function selectConversation(id) { state.selectedId = id; state.messageView = { ...state.messageView, conversationId: id, stickToBottom: true, scrollTop: 0, messageCount: 0, unread: 0, forceScroll: true }; state.selectedConversation = normalizeConversationPayload(await api(`/conversations/${id}`), { conversationId: id }); render(); scheduleMessageViewport(); }
function bindView() {
  $('#logout-button')?.addEventListener('click', async () => { await fetch(`${API}/auth/logout`, { method: 'POST', credentials: 'same-origin' }); state.authenticated = false; state.authUser = null; state.token = ''; localStorage.removeItem('hf_admin_token'); window.location.reload(); });
  $('#refresh-overview')?.addEventListener('click', async () => { await refresh(); toast('Overview actualizado'); });
  $('#conversation-search')?.addEventListener('input', (event) => { state.search = event.target.value; clearTimeout(conversationSearchTimer); conversationSearchTimer = setTimeout(() => refreshConversationList(), 180); });
  $('#customer-search')?.addEventListener('input', (event) => { state.customerSearch = event.target.value; clearTimeout(window.__hfCustomerSearch); window.__hfCustomerSearch = setTimeout(async () => { const customers = await api(`/customers${state.customerSearch ? `?q=${encodeURIComponent(state.customerSearch)}` : ''}`); state.customers = customers; if (!state.customers.some((item) => item.id === state.selectedCustomerId)) { state.selectedCustomerId = ''; state.selectedCustomer = null; } render(); }, 180); });
  $('#new-customer')?.addEventListener('click', async () => { const name = window.prompt('Nombre del cliente'); if (!name) return; const email = window.prompt('Email (opcional)', '') || ''; const phone = window.prompt('Teléfono (opcional)', '') || ''; try { const customer = await api('/customers', { method: 'POST', body: JSON.stringify({ name, email, phone }) }); state.selectedCustomerId = customer.id; state.customers = await api('/customers'); state.selectedCustomer = await api(`/customers/${customer.id}`); render(); toast(customer.existing ? 'Cliente existente seleccionado' : 'Cliente creado'); } catch (error) { toast(error.message); } });
  $('#channel-filter')?.addEventListener('change', (event) => { state.channelFilter = event.target.value; refreshConversationList(); });
  $('#status-filter')?.addEventListener('change', (event) => { state.statusFilter = event.target.value; refreshConversationList(); });
  $('#operator-filter')?.addEventListener('change', (event) => { state.operatorFilter = event.target.value; refreshConversationList(); });
  $('#tag-filter')?.addEventListener('change', (event) => { state.tagFilter = event.target.value; refreshConversationList(); });
  $('#send-manual')?.addEventListener('click', sendManual); $('#manual-message')?.addEventListener('input', (event) => { if (state.selectedId) state.manualDrafts[state.selectedId] = event.target.value; }); $('#manual-message')?.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendManual(); } });
  $('#assistant-switch')?.addEventListener('click', async () => { await api(`/conversations/${state.selectedId}`, { method: 'POST', body: JSON.stringify({ action: 'toggle-assistant', enabled: !state.selectedConversation.assistantEnabled }) }); await selectConversation(state.selectedId); toast('Estado del asistente actualizado'); });
  $('#handoff-button')?.addEventListener('click', () => updateConversation('handoff', 'Conversación derivada a atención humana'));
  $('#takeover-button')?.addEventListener('click', () => updateConversation('takeover', 'Tomaste el control de la conversación'));
  $('#pause-button')?.addEventListener('click', () => updateConversation('pause', 'Asistente pausado para esta conversación'));
  $('#reactivate-button')?.addEventListener('click', () => updateConversation('reactivate', 'Asistente reactivado'));
  $('#resolve-button')?.addEventListener('click', () => updateConversation('resolve', 'Conversación marcada como resuelta'));
  $('#reopen-button')?.addEventListener('click', () => updateConversation('reopen', 'Conversación reabierta'));
  $('#mark-read-button')?.addEventListener('click', async () => { await api(`/conversations/${state.selectedId}`, { method: 'POST', body: JSON.stringify({ action: 'mark-read' }) }); await refreshSelectedConversation(); await refreshConversationList(); toast('Conversación marcada como leída'); });
  $('#simulate-new')?.addEventListener('click', () => setView('playground'));
  $('#refresh-whatsapp')?.addEventListener('click', async () => { state.whatsapp = await api('/whatsapp/status'); render(); toast('Estado de WhatsApp actualizado'); });
  $('#test-whatsapp')?.addEventListener('click', async () => { const button = $('#test-whatsapp'); button.disabled = true; button.textContent = 'Probando…'; try { const result = await api('/whatsapp/test', { method: 'POST' }); state.whatsapp = await api('/whatsapp/status'); render(); toast(result.ok ? 'Conexión con Meta confirmada' : `Meta respondió: ${result.error}`); } catch (error) { toast(error.message); } finally { const current = $('#test-whatsapp'); if (current) { current.disabled = false; current.textContent = 'Probar conexión'; } } });
  $('#test-telegram')?.addEventListener('click', async () => { const button = $('#test-telegram'); button.disabled = true; try { const result = await api('/telegram/test', { method: 'POST' }); state.telegram = result.status || state.telegram; toast(result.ok ? 'Alerta enviada a Telegram' : 'Telegram todavía no está configurado'); } catch (error) { toast(error.message); } finally { button.disabled = false; } });
  $('#playground-send')?.addEventListener('click', sendPlayground); $('#playground-input')?.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendPlayground(); } });
  $('#playground-new')?.addEventListener('click', () => { state.playground = { sessionId: `playground:${Date.now()}`, name: $('#playground-name')?.value || 'Cliente de prueba', channel: $('#playground-channel')?.value || 'whatsapp', messages: [] }; render(); });
  $('#playground-save')?.addEventListener('click', savePlaygroundScenario); $('#playground-evaluate')?.addEventListener('click', evaluatePlaygroundScenario);
  $('#playground-scenario')?.addEventListener('change', replayPlaygroundScenario);
  $('#refresh-opportunities')?.addEventListener('click', async () => { await refresh(); toast('Oportunidades actualizadas'); });
  ['opportunity-channel-filter', 'opportunity-stage-filter', 'opportunity-priority-filter', 'opportunity-operator-filter', 'opportunity-product-filter', 'opportunity-from-filter', 'opportunity-to-filter'].forEach((id) => $(`#${id}`)?.addEventListener(id === 'opportunity-product-filter' ? 'input' : 'change', (event) => { const key = id.replace('opportunity-', '').replace('-filter', ''); state.opportunityFilters[key] = event.target.value; render(); }));
  $('#selected-opportunity-stage')?.addEventListener('change', (event) => { state.selectedOpportunity.stage = event.target.value; });
  $('#selected-opportunity-priority')?.addEventListener('change', (event) => { state.selectedOpportunity.priority = event.target.value; });
  $('#save-opportunity')?.addEventListener('click', saveSelectedOpportunity);
  $('#recover-opportunity')?.addEventListener('click', async () => { if (!state.selectedOpportunity) return; await api(`/opportunities/${state.selectedOpportunity.id}`, { method: 'POST', body: JSON.stringify({ action: 'recover' }) }); await refresh(); toast('Oportunidad recuperada'); });
  $('#convert-opportunity')?.addEventListener('click', convertSelectedOpportunity);
  $('#new-opportunity')?.addEventListener('click', createOpportunityFromPrompt);
  $('#new-opportunity-task')?.addEventListener('click', () => createTaskFromPrompt(state.selectedOpportunity ? { opportunityId: state.selectedOpportunity.id, customerId: state.selectedOpportunity.customerId, conversationId: state.selectedOpportunity.conversationId } : {}));
  $('#refresh-tasks')?.addEventListener('click', async () => { await refresh(); toast('Tareas actualizadas'); });
  $('#task-filter')?.addEventListener('change', (event) => { state.taskFilter = event.target.value; render(); });
  $('#new-task')?.addEventListener('click', () => createTaskFromPrompt({}));
  $('#refresh-automations')?.addEventListener('click', async () => { await refresh(); toast('Automatizaciones actualizadas'); });
  $('#run-automation-cycle')?.addEventListener('click', async () => { try { await api('/automation-cycle', { method: 'POST', body: '{}' }); await refresh(); toast('Eventos procesados'); } catch (error) { toast(error.message); } });
  $('#refresh-semantic')?.addEventListener('click', async () => { await refresh(); toast('Catálogo semántico actualizado'); });
  $('#refresh-commerce')?.addEventListener('click', async () => { await refresh(); toast('Operación comercial actualizada'); });
  $('#shipping-import')?.addEventListener('click', async () => { try { const rules = JSON.parse($('#shipping-rules-json')?.value || '[]'); await api('/shipping/rules/import', { method: 'POST', body: JSON.stringify({ rules, source: 'dashboard_fixture' }) }); await refresh(); toast('Tarifas importadas'); } catch (error) { toast(`No se pudo importar: ${error.message}`); } });
  document.querySelectorAll('[data-commerce-workflow]').forEach((button) => button.addEventListener('click', async () => { button.disabled = true; try { state.selectedCommerceExecution = await api(`/commerce/workflows/${encodeURIComponent(button.dataset.commerceWorkflow)}/run`, { method: 'POST', body: '{}' }); state.commerceExecutions = [state.selectedCommerceExecution, ...state.commerceExecutions]; render(); toast(`Recorrido ${button.dataset.commerceWorkflow} completado`); } catch (error) { toast(`No se pudo ejecutar: ${error.message}`); } finally { button.disabled = false; } }));
  $('#commerce-export')?.addEventListener('click', () => { const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([JSON.stringify(state.selectedCommerceExecution || {}, null, 2)], { type: 'application/json' })); link.download = 'commerce-execution.json'; link.click(); toast('Diagnóstico exportado'); });
  $('#semantic-export')?.addEventListener('click', async () => { try { const response = await fetch(`${API}/semantic-catalog/export`, { credentials: 'same-origin', headers: state.token ? { Authorization: `Bearer ${state.token}` } : {} }); if (!response.ok) throw new Error(`Error ${response.status}`); const blob = await response.blob(); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = 'semantic-catalog.json'; link.click(); URL.revokeObjectURL(link.href); toast('Catálogo exportado'); } catch (error) { toast(`No se pudo exportar: ${error.message}`); } });
  $('#semantic-search')?.addEventListener('input', (event) => { state.semanticSearch = event.target.value; clearTimeout(window.__hfSemanticSearch); window.__hfSemanticSearch = setTimeout(() => refresh(), 180); });
  $('#semantic-category')?.addEventListener('change', (event) => { state.semanticCategory = event.target.value; refresh(); });
  $('#semantic-family')?.addEventListener('change', (event) => { state.semanticFamily = event.target.value; refresh(); });
  $('#semantic-status')?.addEventListener('change', (event) => { state.semanticStatus = event.target.value; refresh(); });
  $('#semantic-save')?.addEventListener('click', async () => { if (!state.selectedSemanticId) return; const rows = [...document.querySelectorAll('.semantic-attribute-value')]; try { for (const input of rows) { const attribute = input.dataset.semanticAttribute; const status = $(`.semantic-attribute-status[data-semantic-attribute="${CSS.escape(attribute)}"]`)?.value; await api(`/semantic-catalog/${encodeURIComponent(state.selectedSemanticId)}/attributes/${encodeURIComponent(attribute)}`, { method: 'PUT', body: JSON.stringify({ value: input.value || null, status, reviewedBy: state.authUser || 'dashboard' }) }); } state.selectedSemantic = await api(`/semantic-catalog/${encodeURIComponent(state.selectedSemanticId)}`); state.semanticMetrics = await api('/semantic-metrics'); render(); toast('Atributos guardados'); } catch (error) { toast(`No se pudo guardar: ${error.message}`); } });
  $('#semantic-reject')?.addEventListener('click', async () => { if (!state.selectedSemanticId) return; const attribute = window.prompt('Qué atributo querés marcar como rechazado?', 'fit'); if (!attribute) return; try { await api(`/semantic-catalog/${encodeURIComponent(state.selectedSemanticId)}/attributes/${encodeURIComponent(attribute)}`, { method: 'PUT', body: JSON.stringify({ status: 'rejected', reviewedBy: state.authUser || 'dashboard' }) }); state.selectedSemantic = await api(`/semantic-catalog/${encodeURIComponent(state.selectedSemanticId)}`); render(); toast('Atributo marcado para revisión'); } catch (error) { toast(error.message); } });
  $('#semantic-save-synonym')?.addEventListener('click', async () => { const attribute = $('#semantic-synonym-attribute')?.value.trim(); const normalizedValue = $('#semantic-synonym-value')?.value.trim(); const terms = $('#semantic-synonym-terms')?.value.trim(); if (!attribute || !normalizedValue || !terms) return toast('Completá atributo, valor y términos'); try { await api('/semantic-synonyms', { method: 'POST', body: JSON.stringify({ attribute, normalizedValue, terms }) }); state.semanticSynonyms = await api('/semantic-synonyms'); render(); toast('Sinónimo guardado'); } catch (error) { toast(`No se pudo guardar: ${error.message}`); } });
  $('#create-automation')?.addEventListener('click', createAutomationFromForm);
  $('#create-template')?.addEventListener('click', createTemplateFromForm);
  $('#add-kb')?.addEventListener('click', addKnowledge); $('#export-leads')?.addEventListener('click', exportLeads); $('#save-settings')?.addEventListener('click', () => saveSettings(true)); $('#save-settings-2')?.addEventListener('click', () => saveSettings(true)); $('#save-settings-draft')?.addEventListener('click', () => saveSettings(false)); $('#settings-preview')?.addEventListener('click', previewSettings); $('#settings-compare')?.addEventListener('click', compareSettings);
  if (state.view === 'inbox' && state.selectedConversation?.customerId && !$('#open-customer')) { $('.context-section.profile')?.insertAdjacentHTML('beforeend', '<button class="button secondary" id="open-customer" style="margin-top:8px">Ver ficha del cliente</button>'); $('#open-customer')?.addEventListener('click', async () => { state.selectedCustomerId = state.selectedConversation.customerId; state.selectedCustomer = await api(`/customers/${state.selectedCustomerId}`); setView('customers'); }); }
  document.querySelectorAll('.lead-status-select, .lead-assignee-select').forEach((select) => select.addEventListener('change', async () => { const body = select.classList.contains('lead-status-select') ? { status: select.value } : { assignedTo: select.value }; try { await api(`/leads/${encodeURIComponent(select.dataset.lead)}`, { method: 'PUT', body: JSON.stringify(body) }); state.leads = await api('/leads'); state.opportunities = await api('/opportunities'); render(); toast('Lead actualizado'); } catch (error) { toast(error.message); } }));
}
async function saveSelectedOpportunity() { if (!state.selectedOpportunity) return; try { state.selectedOpportunity = await api(`/opportunities/${encodeURIComponent(state.selectedOpportunity.id)}`, { method: 'PUT', body: JSON.stringify({ stage: $('#selected-opportunity-stage')?.value, assignedTo: $('#selected-opportunity-assignee')?.value || null, priority: $('#selected-opportunity-priority')?.value, nextAction: $('#selected-opportunity-next-action')?.value || '' }) }); await refresh(); toast('Oportunidad actualizada'); } catch (error) { toast(error.message); } }
async function convertSelectedOpportunity() { if (!state.selectedOpportunity) return; const orderId = window.prompt('ID del pedido fixture autorizado', 'fixture_order_1001'); if (!orderId) return; try { const result = await api(`/opportunities/${encodeURIComponent(state.selectedOpportunity.id)}`, { method: 'POST', body: JSON.stringify({ action: 'convert', orderId }) }); state.selectedOpportunity = result.opportunity; await refresh(); toast('Conversión verificada vinculada'); } catch (error) { toast(`No se convirtió: ${error.message}`); } }
async function createOpportunityFromPrompt() { const customerId = state.selectedCustomerId || window.prompt('ID del cliente asociado'); if (!customerId) return; const product = window.prompt('Producto de interés (opcional)', '') || ''; try { const opportunity = await api('/opportunities', { method: 'POST', body: JSON.stringify({ customerId, products: product ? [product] : [], channel: 'dashboard', priority: 'normal' }) }); state.selectedOpportunityId = opportunity.id; state.selectedOpportunity = opportunity; await refresh(); toast('Oportunidad creada'); } catch (error) { toast(error.message); } }
async function createTaskFromPrompt(context = {}) { const title = window.prompt('Título de la tarea'); if (!title) return; const dueAt = window.prompt('Vencimiento ISO opcional', '') || null; try { await api('/tasks', { method: 'POST', body: JSON.stringify({ ...context, title, dueAt, type: 'request_follow_up', assignedTo: 'perkor-admin' }) }); await refresh(); if (state.view !== 'tasks') setView('tasks'); toast('Tarea creada'); } catch (error) { toast(error.message); } }
async function createAutomationFromForm() { const name = $('#automation-name')?.value.trim(); if (!name) return toast('La regla necesita un nombre'); let conditions; let actions; try { conditions = JSON.parse($('#automation-conditions')?.value || '[]'); actions = JSON.parse($('#automation-actions')?.value || '[]'); } catch { return toast('Condiciones o acciones JSON inválidas'); } try { await api('/automations', { method: 'POST', body: JSON.stringify({ name, description: $('#automation-description')?.value || '', trigger: { type: $('#automation-trigger')?.value }, conditions, actions, delayMs: Number($('#automation-delay')?.value || 0), status: $('#automation-status')?.value }) }); await refresh(); toast('Automatización guardada'); } catch (error) { toast(error.message); } }
async function createTemplateFromForm() { const name = $('#template-name')?.value.trim(); const content = $('#template-content')?.value.trim(); if (!name || !content) return toast('Completá nombre y contenido'); try { await api('/message-templates', { method: 'POST', body: JSON.stringify({ name, content, channel: $('#template-channel')?.value || 'simulator', category: 'general', status: 'active' }) }); await refresh(); toast('Plantilla guardada'); } catch (error) { toast(error.message); } }
async function sendManual() { const input = $('#manual-message'); const text = input?.value.trim(); if (!text || !state.selectedId) return; await api(`/conversations/${state.selectedId}`, { method: 'POST', body: JSON.stringify({ action: 'send', text }) }); state.manualDrafts[state.selectedId] = ''; input.value = ''; await selectConversation(state.selectedId); toast('Mensaje enviado'); }
async function updateConversation(action, message) { await api(`/conversations/${state.selectedId}`, { method: 'POST', body: JSON.stringify({ action }) }); await selectConversation(state.selectedId); toast(message); }
async function sendPlayground() {
  const input = $('#playground-input');
  const button = $('#playground-send');
  const text = input?.value.trim();
  if (!text || button?.disabled) return;

  const started = performance.now();
  if (button) {
    button.disabled = true;
    button.textContent = 'Procesando…';
  }
  const provider = $('#inspector-provider');
  const latency = $('#inspector-latency');
  const tools = $('#inspector-tools');
  if (provider) provider.textContent = 'Procesando';
  if (latency) latency.textContent = '—';
  if (tools) tools.innerHTML = '<span class="muted" style="font-size:11px">Ejecutando agente…</span>';

  try {
    state.playground.name = $('#playground-name')?.value.trim() || state.playground.name;
    state.playground.channel = $('#playground-channel')?.value || state.playground.channel;
    const result = await api('/playground/messages', {
      method: 'POST',
      body: JSON.stringify({ name: state.playground.name, sessionId: state.playground.sessionId, channel: state.playground.channel, text, flush: true })
    });
    if (!result.conversationId) throw new Error('El simulador no devolvió una conversación');

    input.value = '';
    const conv = await api(`/conversations/${result.conversationId}`);
    state.playground.messages = conv.messages || result.messages || [];
    const messages = $('#playground-messages');
    if (!messages) throw new Error('No se encontró el panel de mensajes del Playground');
    messages.innerHTML = state.playground.messages.length ? state.playground.messages.slice(-12).map(messageBubble).join('') : '<div class="empty-state">Sin mensajes</div>';
    messages.scrollTop = messages.scrollHeight;
    const last = state.playground.messages.at(-1);
    if (provider) provider.textContent = last?.provider || 'mock';
    if (latency) latency.textContent = `${Math.max(1, Math.round(performance.now() - started))} ms`;
    $('#inspector-context').textContent = `${last?.toolCalls?.length || 0} herramientas`;
    if (tools) tools.innerHTML = (last?.toolCalls || []).map((tool) => `<span class="tool-chip">✓ ${esc(tool.name)} · ${esc(tool.status)}</span>`).join('') || '<span class="muted" style="font-size:11px">Sin herramientas</span>';
    toast('Respuesta generada en el simulador');
  } catch (error) {
    if (provider) provider.textContent = 'Error';
    if (latency) latency.textContent = `${Math.max(1, Math.round(performance.now() - started))} ms`;
    if (tools) tools.innerHTML = `<span class="muted" style="font-size:11px">${esc(error.message || 'No se pudo ejecutar')}</span>`;
    toast(`No se pudo ejecutar el Playground: ${error.message || 'error desconocido'}`);
  } finally {
    const current = $('#playground-send');
    if (current) {
      current.disabled = false;
      current.textContent = 'Ejecutar';
    }
  }
}
async function loadKnowledgeEntry(id) {
  try {
    state.selectedKnowledge = await api(`/knowledge/${encodeURIComponent(id)}`);
    state.knowledgeDraft = null;
    state.knowledgeDirty = false;
    render();
    $('#knowledge-title')?.focus();
  } catch (error) { toast(`No se pudo abrir la entrada: ${error.message}`); }
}

function readKnowledgeEditor() {
  if (!$('#knowledge-editor')) return null;
  return { title: $('#knowledge-title')?.value || '', type: $('#knowledge-type')?.value || 'faq', status: $('#knowledge-status')?.value || 'draft', content: $('#knowledge-content')?.value || '' };
}

async function saveKnowledgeEntry() {
  const payload = readKnowledgeEditor();
  if (!payload) return;
  const isNew = !state.selectedKnowledge?.id;
  if (!payload.title.trim() || !payload.content.trim()) return toast('Completá el título y el contenido');
  try {
    const result = await api(isNew ? '/knowledge' : `/knowledge/${encodeURIComponent(state.selectedKnowledge.id)}`, { method: isNew ? 'POST' : 'PUT', body: JSON.stringify(isNew ? payload : { ...payload, updatedAt: state.selectedKnowledge.updatedAt }) });
    state.knowledge = await api('/knowledge');
    state.selectedKnowledge = result;
    state.knowledgeDraft = null;
    state.knowledgeDirty = false;
    render();
    toast(isNew ? 'Entrada guardada' : 'Entrada actualizada');
  } catch (error) {
    if (error.message === 'knowledge_conflict') toast('La entrada cambió en otra sesión. Recargá y revisá antes de guardar');
    else toast(`No se pudo guardar: ${error.message}`);
  }
}

function captureKnowledgeEditor() {
  if (!state.knowledgeDirty || !$('#knowledge-editor')) return;
  state.knowledgeDraft = { ...(state.selectedKnowledge || { id: null, status: 'draft', type: 'faq' }), ...readKnowledgeEditor() };
}

async function addKnowledge() {
  state.selectedKnowledge = { id: null, tenantId: '', title: '', type: 'faq', status: 'draft', content: '', updatedAt: null };
  state.knowledgeDraft = null;
  state.knowledgeDirty = false;
  setView('knowledge');
  setTimeout(() => $('#knowledge-title')?.focus(), 0);
}
function exportLeads() { const rows = [['Contacto', 'Teléfono', 'Estado', 'Productos', 'Notas'], ...state.leads.map((lead) => [lead.contact?.name, lead.contact?.phone, lead.status, (lead.products || []).join(' | '), lead.notes])]; const csv = rows.map((row) => row.map((cell) => `"${String(cell || '').replaceAll('"', '""')}"`).join(',')).join('\n'); const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); link.download = 'horizon-fit-leads.csv'; link.click(); toast('Exportación descargada'); }
function collectSettings() {
  const data = {}; ['assistantName', 'identity', 'personality', 'instructions', 'businessHours', 'handoffRules', 'tone', 'formality', 'responseLength', 'emojiUsage', 'vocabulary', 'ambiguityHandling', 'recommendationCriteria', 'outOfContext', 'humanHandoff', 'errorHandling', 'brandContext'].forEach((key) => { const el = $(`#setting-${key}`); if (el) data[key] = el.value; });
  data.model = $('#setting-model')?.value || data.model; data.showTypingIndicator = $('#setting-showTypingIndicator')?.checked !== false; return data;
}
async function saveSettings(activate = true) { const data = collectSettings(); const label = window.prompt('Nombre de esta versión', activate ? 'Configuración activa' : 'Prueba de personalidad'); if (label === null) return; const version = await api('/settings/versions', { method: 'POST', body: JSON.stringify({ label, activate, settings: data }) }); if (activate) state.settings = version.settings; state.settingsHistory = await api('/settings/history'); render(); toast(activate ? 'Configuración activada' : 'Versión de prueba guardada'); }
async function previewSettings() { const input = $('#settings-preview-input'); const output = $('#settings-preview-output'); const text = input?.value.trim(); if (!text) return toast('Escribí una consulta para probar'); output.textContent = 'Procesando…'; try { const result = await api('/playground/preview', { method: 'POST', body: JSON.stringify({ text, name: 'Vista previa', channel: 'webchat', settings: collectSettings() }) }); output.textContent = result.reply || 'El motor no generó una respuesta'; toast('Vista previa generada sin enviar mensajes'); } catch (error) { output.textContent = `No se pudo generar: ${error.message}`; } }
async function compareSettings() { const input = $('#settings-compare-input'); const output = $('#settings-compare-output'); const text = input?.value.trim(); if (!text) return toast('Escribí una consulta para comparar'); output.innerHTML = '<span class="muted">Comparando…</span>'; try { const result = await api('/playground/compare', { method: 'POST', body: JSON.stringify({ text, variants: [{ name: 'Activa', settings: state.settings || {} }, { name: 'Borrador', settings: collectSettings() }] }) }); output.innerHTML = result.results.map((item) => `<div class="sim-note"><strong>${esc(item.name)}</strong><br>${esc(item.reply || 'Sin respuesta')}<br><span class="muted">${esc(item.provider || 'mock')} · ${item.toolCalls?.length || 0} tools</span></div>`).join(''); } catch (error) { output.innerHTML = `<span class="muted">No se pudo comparar: ${esc(error.message)}</span>`; } }
async function savePlaygroundScenario() { const messages = (state.playground.messages || []).filter((message) => message.direction === 'inbound').map((message) => ({ text: message.text, channel: state.playground.channel })); if (!messages.length) return toast('La sesión todavía no tiene mensajes para guardar'); const name = window.prompt('Nombre del escenario', `${state.playground.name} · ${state.playground.channel}`); if (!name) return; await api('/playground/scenarios', { method: 'POST', body: JSON.stringify({ name, messages }) }); state.playgroundScenarios = await api('/playground/scenarios'); render(); toast('Escenario guardado'); }
async function replayPlaygroundScenario(event) { const scenarioId = event?.target?.value; if (!scenarioId) return; const result = await api(`/playground/scenarios/${encodeURIComponent(scenarioId)}/run`, { method: 'POST', body: JSON.stringify({ name: 'Reproducción local' }) }); state.playground = { sessionId: result.sessionId, scenarioId, name: 'Reproducción local', channel: result.results?.[0]?.simulatedChannel || 'whatsapp', messages: result.conversation ? result.conversation.messages || [] : result.results.at(-1)?.messages || [] }; render(); toast('Escenario reproducido'); }
async function evaluatePlaygroundScenario() { const scenarioId = state.playground.scenarioId || $('#playground-scenario')?.value; if (!scenarioId) return toast('Elegí primero un escenario guardado'); try { const result = await api('/playground/evaluate', { method: 'POST', body: JSON.stringify({ scenarioId }) }); toast(`Evaluación local: ${result.passed}/${result.total} aprobadas`); } catch (error) { toast(`No se pudo evaluar: ${error.message}`); } }

document.addEventListener('DOMContentLoaded', async () => { try { const session = await fetch(`${API}/auth/session`, { credentials: 'same-origin' }).then((response) => response.json()); state.authMode = session.mode || 'legacy_token'; state.authenticated = Boolean(session.authenticated); state.authUser = session.username || null; await api('/bootstrap'); await refresh(); connectRealtime(); } catch (error) { toast(`No se pudo cargar: ${error.message}`); } });

function channelConnectionLabel(channel) {
  return ({ not_configured: 'Sin configurar', configured_not_checked: 'Configuración incompleta', connected: 'Operativo', auth_error: 'Error de autenticación', error: 'Error' }[channel.connectionStatus] || channel.connectionStatus || 'Sin comprobar');
}

function legacyChannelsView() {
  return `${shell('Canales e integraciones', 'Cada canal mantiene credenciales, webhook, políticas e identidad independientes.', '<button class="button secondary" data-view="inbox">Ver bandeja unificada</button>')}<section class="grid-2">${state.channels.map((channel) => `<div class="surface"><div class="surface-header"><div><h2 class="surface-title">${esc(channel.label)}</h2><p class="surface-note">${esc(channel.description || channel.kind)}</p></div><span class="tag ${channel.connectionStatus === 'connected' ? 'green' : channel.connectionStatus === 'auth_error' || channel.connectionStatus === 'error' ? 'orange' : ''}">${esc(channelConnectionLabel(channel))}</span></div><div class="detail-row"><span>Canal</span><strong class="mono">${esc(channel.id)}</strong></div><div class="detail-row"><span>Estado operativo</span><strong>${channel.enabled ? 'Activado' : 'Desactivado'}</strong></div><div class="detail-row"><span>Webhook</span><strong class="mono">${esc(channel.webhookPath || 'No configurado')}</strong></div><h3 class="context-title" style="margin-top:18px">Capacidades</h3><div class="bubble-tools">${(channel.capabilities || []).map((capability) => `<span class="tool-chip">${esc(capability)}</span>`).join('')}</div><div class="stack" style="margin-top:17px"><button class="button secondary" data-channel-action="test" data-channel-id="${esc(channel.id)}">Comprobar conexión</button><button class="button ${channel.enabled ? 'secondary' : 'lime'}" data-channel-action="${channel.enabled ? 'disable' : 'enable'}" data-channel-id="${esc(channel.id)}">${channel.enabled ? 'Desactivar canal' : 'Activar canal'}</button>${channel.id === 'whatsapp' ? '<button class="button lime" data-view="whatsapp">Abrir diagnóstico</button>' : ''}</div></div>`).join('')}</section>`;
}

channelsView = legacyChannelsView;

function productionChannelsView() {
  const stateLabel = (value, positive = false) => value ? `<span class="tag ${positive ? 'green' : ''}">${esc(value)}</span>` : '<span class="muted">Pendiente</span>';
  const timestamp = (value) => value ? esc(fmtDate(value)) : '<span class="muted">Sin evidencia</span>';
  const channelRequirements = {
    instagram: 'Instagram Login: instagram_business_basic + instagram_business_manage_messages. Verificá también el webhook de la cuenta profesional.',
    messenger: 'Facebook Page: pages_messaging + pages_manage_metadata. La página debe instalar la aplicación y suscribirse a messages.',
    whatsapp: 'Cloud API: token, Phone Number ID, WABA y webhook HMAC.',
  };
  return `${shell('Canales e integraciones', 'Cada canal mantiene credenciales, webhook, políticas e identidad independientes.', '<button class="button secondary" data-view="inbox">Ver bandeja unificada</button><button class="button secondary" id="test-telegram">Probar alerta Telegram</button>')}<section class="grid-2">${state.channels.map((channel) => { const d = channel.diagnostics || {}; const lastError = typeof d.lastError === 'string' ? d.lastError : d.lastError?.message || ''; const configured = d.credentialsConfigured === true || d.connectionStatus === 'connected'; const webhook = d.webhookConfigured === true; const automationEnabled = channel.automationEnabled !== false; return `<div class="surface"><div class="surface-header"><div><h2 class="surface-title">${esc(channel.label)}</h2><p class="surface-note">${esc(channel.description || channel.kind)}</p></div>${stateLabel(channel.connectionStatus === 'connected' ? 'Operativo' : channelConnectionLabel(channel), channel.connectionStatus === 'connected')}</div><div class="detail-row"><span>Adaptador</span><strong>${channel.status === 'available' || channel.status === 'active' ? 'Disponible' : esc(channel.status || 'No disponible')}</strong></div><div class="detail-row"><span>Automatización</span><strong>${automationEnabled ? 'Activa' : 'Pausada'} · recepción siempre activa</strong></div><div class="detail-row"><span>Credenciales</span><strong>${configured ? '<span class="tag green">Configuradas</span>' : '<span class="tag orange">Faltan datos</span>'}</strong></div><div class="detail-row"><span>Autenticación</span><strong>${d.authenticated ? '<span class="tag green">Comprobada</span>' : '<span class="muted">No comprobada</span>'}</strong></div><div class="detail-row"><span>Webhook</span><strong>${webhook ? '<span class="tag green">Configurado</span>' : '<span class="tag orange">Pendiente</span>'}</strong></div><div class="detail-row"><span>Ruta</span><strong class="mono">${esc(channel.webhookPath || 'No configurado')}</strong></div><div class="detail-row"><span>Último mensaje recibido</span><strong>${timestamp(d.lastReceivedMessageAt || d.lastEventAt)}</strong></div><div class="detail-row"><span>Última respuesta enviada</span><strong>${timestamp(d.lastMessageSentAt)}</strong></div>${lastError ? `<div class="sim-note" style="margin-top:12px;background:#fff0e6;border-color:#f2d2bc;color:#8e5b37"><strong>Último error</strong><br>${esc(lastError)}</div>` : ''}<h3 class="context-title" style="margin-top:18px">Requisitos</h3><p class="muted" style="font-size:11px;line-height:1.5">${esc(channelRequirements[channel.id] || 'Adapter preparado para este canal.')}</p><div class="bubble-tools">${(channel.capabilities || []).map((capability) => `<span class="tool-chip">${esc(capability)}</span>`).join('')}</div><div class="stack" style="margin-top:17px"><button class="button secondary" data-channel-action="test" data-channel-id="${esc(channel.id)}">Comprobar conexión</button><button class="button ${automationEnabled ? 'secondary' : 'lime'}" data-channel-action="${automationEnabled ? 'pause' : 'resume'}" data-channel-id="${esc(channel.id)}">${automationEnabled ? 'Pausar respuestas automáticas' : 'Reactivar respuestas automáticas'}</button>${channel.id === 'whatsapp' ? '<button class="button lime" data-view="whatsapp">Abrir diagnóstico</button>' : `<button class="button secondary" data-view="channel-${esc(channel.id)}">Abrir canal</button>`}</div></div>`; }).join('')}</section>`;
}

channelsView = productionChannelsView;

document.addEventListener('click', async (event) => {
  const automationAction = event.target.closest('[data-automation-action]');
  if (automationAction) {
    const id = automationAction.dataset.automationId; const action = automationAction.dataset.automationAction;
    try { const result = await api(`/automations/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: '{}' }); if (action === 'test') state.automationTestResult = result.preview || result; await refresh(); if (action === 'test') render(); toast(action === 'test' ? 'Regla evaluada en modo seguro' : 'Automatización actualizada'); } catch (error) { toast(error.message); }
    return;
  }
  const deleteAutomationButton = event.target.closest('[data-delete-automation]');
  if (deleteAutomationButton) { try { await api(`/automations/${encodeURIComponent(deleteAutomationButton.dataset.deleteAutomation)}`, { method: 'DELETE' }); await refresh(); toast('Automatización eliminada'); } catch (error) { toast(error.message); } return; }
  const ackAlert = event.target.closest('[data-ack-alert]');
  if (ackAlert) { try { await api(`/alerts/${encodeURIComponent(ackAlert.dataset.ackAlert)}/ack`, { method: 'POST' }); await refresh(); toast('Alerta marcada como atendida'); } catch (error) { toast(error.message); } return; }
  const feedbackButton = event.target.closest('[data-feedback-message]');
  if (feedbackButton) {
    const note = window.prompt('Qué problema querés registrar en esta respuesta?', '');
    if (note === null) return;
    const correction = window.prompt('Qué debería responder la próxima vez?', '');
    try { await api(`/messages/${encodeURIComponent(feedbackButton.dataset.feedbackMessage)}/feedback`, { method: 'POST', body: JSON.stringify({ rating: 'negative', category: 'respuesta', note, correction }) }); state.feedback = await api('/feedback'); toast('Anotación guardada para revisión'); } catch (error) { toast(error.message); }
    return;
  }
  const restoreButton = event.target.closest('[data-restore-settings]');
  if (restoreButton) { try { state.settings = await api('/settings/restore', { method: 'POST', body: JSON.stringify({ versionId: restoreButton.dataset.restoreSettings }) }); state.settingsHistory = await api('/settings/history'); render(); toast('Versión restaurada y activada'); } catch (error) { toast(error.message); } return; }
  const semanticProduct = event.target.closest('[data-semantic-id]');
  if (semanticProduct) { state.selectedSemanticId = semanticProduct.dataset.semanticId; state.selectedSemantic = await api(`/semantic-catalog/${encodeURIComponent(state.selectedSemanticId)}`).catch(() => null); render(); return; }
  const knowledgeRow = event.target.closest('[data-knowledge-id]');
  if (knowledgeRow) { await loadKnowledgeEntry(knowledgeRow.dataset.knowledgeId); return; }
  if (event.target.id === 'knowledge-save') { await saveKnowledgeEntry(); return; }
  if (event.target.id === 'knowledge-cancel') { state.knowledgeDraft = null; state.knowledgeDirty = false; render(); return; }
  if (event.target.id === 'knowledge-close') { state.selectedKnowledge = null; state.knowledgeDraft = null; state.knowledgeDirty = false; render(); return; }
  const viewButton = event.target.closest('[data-view]');
  if (viewButton) {
    event.preventDefault();
    setView(viewButton.dataset.view);
    return;
  }
  const conversationRowElement = event.target.closest('[data-conversation]');
  if (conversationRowElement) {
    await selectConversation(conversationRowElement.dataset.conversation);
    return;
  }
  const customerRowElement = event.target.closest('[data-customer]');
  if (customerRowElement) {
    state.selectedCustomerId = customerRowElement.dataset.customer;
    try { state.selectedCustomer = await api(`/customers/${encodeURIComponent(state.selectedCustomerId)}`); render(); } catch (error) { toast(error.message); }
    return;
  }
  const openConversation = event.target.closest('[data-open-conversation]');
  if (openConversation) {
    state.selectedId = openConversation.dataset.openConversation;
    state.view = 'inbox';
    state.selectedConversation = normalizeConversationPayload(await api(`/conversations/${encodeURIComponent(state.selectedId)}`).catch(() => null), { conversationId: state.selectedId });
    render();
    return;
  }
  const opportunityRow = event.target.closest('[data-opportunity]');
  if (opportunityRow) {
    state.selectedOpportunityId = opportunityRow.dataset.opportunity;
    state.selectedOpportunity = await api(`/opportunities/${encodeURIComponent(state.selectedOpportunityId)}`).catch(() => null);
    setView('opportunities');
    return;
  }
  const completeTask = event.target.closest('[data-complete-task]');
  if (completeTask) {
    const task = state.tasks.find((item) => item.id === completeTask.dataset.completeTask);
    if (!task) return;
    try { await api(`/tasks/${encodeURIComponent(task.id)}`, { method: 'PUT', body: JSON.stringify({ status: task.status === 'completed' ? 'open' : 'completed' }) }); await refresh(); toast(task.status === 'completed' ? 'Tarea reabierta' : 'Tarea completada'); } catch (error) { toast(error.message); }
    return;
  }
  const button = event.target.closest('[data-channel-action]');
  if (!button) return;
  button.disabled = true;
  try { const result = await api(`/channels/${encodeURIComponent(button.dataset.channelId)}`, { method: 'POST', body: JSON.stringify({ action: button.dataset.channelAction }) }); toast(result.ok === false ? (result.error || 'No se pudo comprobar') : 'Integración actualizada'); await refresh(); } catch (error) { toast(error.message); } finally { button.disabled = false; }
});

document.addEventListener('input', (event) => {
  if (!event.target.closest('#knowledge-editor')) return;
  state.knowledgeDirty = true;
  state.knowledgeDraft = { ...(state.selectedKnowledge || {}), ...readKnowledgeEditor() };
  const label = document.querySelector('.knowledge-dirty-state');
  if (label) label.textContent = 'Cambios sin guardar';
});

document.addEventListener('keydown', async (event) => {
  const row = event.target.closest?.('[data-knowledge-id]');
  if (row && event.key === 'Enter') { event.preventDefault(); await loadKnowledgeEntry(row.dataset.knowledgeId); }
});

window.addEventListener('beforeunload', (event) => {
  if (!state.knowledgeDirty) return;
  event.preventDefault();
  event.returnValue = '';
});

function dashboardEditorFocused() {
  const active = document.activeElement;
  return Boolean(active && active !== document.body && active.matches?.('input, textarea, select, [contenteditable="true"]'));
}

function captureDashboardEditor() {
  captureKnowledgeEditor();
  const active = document.activeElement;
  if (!active?.id || !active.matches?.('input, textarea, [contenteditable="true"]')) {
    window.__hfFocusedEditor = null;
    return;
  }
  if (active.id === 'manual-message' && state.selectedId) state.manualDrafts[state.selectedId] = active.value;
  if (active.id === 'conversation-search') state.search = active.value;
  if (active.id === 'customer-search') state.customerSearch = active.value;
  window.__hfFocusedEditor = { id: active.id, start: active.selectionStart, end: active.selectionEnd };
}

function restoreDashboardEditor() {
  const focus = window.__hfFocusedEditor;
  window.__hfFocusedEditor = null;
  if (!focus) return;
  const element = document.getElementById(focus.id);
  if (!element) return;
  if (focus.id === 'manual-message') element.value = state.manualDrafts[state.selectedId] || '';
  if (focus.id === 'conversation-search') element.value = state.search || '';
  if (focus.id === 'customer-search') element.value = state.customerSearch || '';
  element.focus({ preventScroll: true });
  if (typeof focus.start === 'number' && typeof element.setSelectionRange === 'function') element.setSelectionRange(focus.start, focus.end);
}

function scheduleRealtimeRefresh() {
  clearTimeout(window.__hfRefresh);
  window.__hfRefreshPending = true;
  const attemptRefresh = async () => {
    if (dashboardEditorFocused()) {
      window.__hfRefresh = setTimeout(attemptRefresh, 750);
      return;
    }
    window.__hfRefreshPending = false;
      const messages = $('#messages');
      const viewport = captureMessageViewport();
      const stickToBottom = !messages || viewport?.stickToBottom !== false;
    try {
      await refresh();
      const updatedMessages = $('#messages');
      if (stickToBottom && updatedMessages) state.messageView = { ...state.messageView, forceScroll: true };
      scheduleMessageViewport(viewport);
    } catch { /* The next realtime event or reconnect will retry the refresh. */ }
  };
  window.__hfRefresh = setTimeout(attemptRefresh, 250);
}

document.addEventListener('focusout', () => {
  if (window.__hfRefreshPending && !dashboardEditorFocused()) scheduleRealtimeRefresh();
});

async function connectRealtime() {
  let retryMs = 1_000;
  while (!window.__hfRealtimeStopped) {
    try {
      const response = await fetch('/api/events', { credentials: 'same-origin', headers: state.token ? { Authorization: `Bearer ${state.token}` } : {} });
      if (!response.ok || !response.body) throw new Error(`realtime_${response.status}`);
      retryMs = 1_000;
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let separator;
        while ((separator = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, separator);
          buffer = buffer.slice(separator + 2);
          const event = frame.match(/^event:\s*([^\n]+)/m)?.[1]?.trim();
          if (event === 'state_changed') scheduleRealtimeRefresh();
        }
      }
    } catch { /* Reconnect below; transient dashboard/network errors must not disable realtime permanently. */ }
    if (window.__hfRealtimeStopped) break;
    await new Promise((resolve) => setTimeout(resolve, retryMs));
    retryMs = Math.min(retryMs * 2, 30_000);
  }
}

state.statusFilter ||= '';
const renderWithStatusFilter = render;
render = () => { const viewport = captureMessageViewport(); captureDashboardEditor(); renderWithStatusFilter(); const channelSelect = $('#channel-filter'); if (channelSelect && !$('#status-filter')) { const tags = [...new Set(state.conversations.flatMap((item) => item.contact?.tags || []))].sort(); channelSelect.insertAdjacentHTML('afterend', `<select id="status-filter" style="width:100%;height:30px;margin-top:7px;border:1px solid var(--line);border-radius:7px;padding:0 8px;font-size:10px;background:#fff"><option value="">Todos los estados</option><option value="pending" ${state.statusFilter === 'pending' ? 'selected' : ''}>Pendientes</option><option value="human" ${state.statusFilter === 'human' ? 'selected' : ''}>En atención humana</option><option value="open" ${state.statusFilter === 'open' ? 'selected' : ''}>Abiertas</option><option value="resolved" ${state.statusFilter === 'resolved' ? 'selected' : ''}>Resueltas</option><option value="closed" ${state.statusFilter === 'closed' ? 'selected' : ''}>Cerradas</option></select><select id="operator-filter" style="width:100%;height:30px;margin-top:7px;border:1px solid var(--line);border-radius:7px;padding:0 8px;font-size:10px;background:#fff"><option value="">Todos los operadores</option>${(state.operators || []).map((operator) => `<option value="${esc(operator.id)}" ${state.operatorFilter === operator.id ? 'selected' : ''}>${esc(operator.name)}</option>`).join('')}</select><select id="tag-filter" style="width:100%;height:30px;margin-top:7px;border:1px solid var(--line);border-radius:7px;padding:0 8px;font-size:10px;background:#fff"><option value="">Todas las etiquetas</option>${tags.map((tag) => `<option value="${esc(tag)}" ${state.tagFilter === tag ? 'selected' : ''}>${esc(tag)}</option>`).join('')}</select>`); } restoreDashboardEditor(); scheduleMessageViewport(viewport); };
document.addEventListener('change', async (event) => {
  if (event.target.id !== 'status-filter') return;
  state.statusFilter = event.target.value;
  refreshConversationList();
});

function enhancedInboxView() {
  const c = state.selectedConversation;
  const first = (c?.contact?.name || '?').split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  const operators = [{ id: 'perkor-admin', name: 'Administrador' }];
  const notes = c?.notes || [];
  const technical = c?.technicalError ? `<div class="sim-note" style="margin:10px 14px;background:#fff0e6;border-color:#f2d2bc;color:#8e5b37"><strong>Error técnico ${esc(c.technicalError.kind || '')}</strong>${c.technicalError.message ? ` · ${esc(c.technicalError.message)}` : ''}<br><span>El asistente permanece activo; los fallos de infraestructura no derivan automáticamente a una persona.</span></div>` : '';
  const original = `${shell('Bandeja de conversaciones', 'Atendé WhatsApp, Instagram, Messenger y Webchat desde una vista propia.', '<button class="button secondary" id="simulate-new">＋ Simular mensaje</button>')}<section class="inbox-layout"><div class="conversation-list"><div class="inbox-pane-title"><h2>Conversaciones</h2><span class="count-label">${state.conversations.length} activas</span></div><div class="conversation-search"><input id="conversation-search" value="${esc(state.search)}" placeholder="Buscar contacto o mensaje…" /><select id="channel-filter" style="width:100%;height:30px;margin-top:7px;border:1px solid var(--line);border-radius:7px;padding:0 8px;font-size:10px;background:#fff"><option value="">Todos los canales</option>${state.channels.filter((channel) => channel.id !== 'simulator').map((channel) => `<option value="${channel.id}" ${state.channelFilter === channel.id ? 'selected' : ''}>${esc(channel.label)}</option>`).join('')}<option value="simulator" ${state.channelFilter === 'simulator' ? 'selected' : ''}>Simulador</option></select></div><div id="conversation-list-items">${state.conversations.map(conversationRow).join('')}</div></div><div class="message-pane">${c ? technical + `<div class="conversation-header"><div class="contact-heading"><div class="avatar">${first}</div><div><strong>${esc(c.contact?.name || 'Contacto')}</strong><span>${esc(channelLabel(c.channel))} · ${esc(c.contact?.phone || c.externalUserId || 'Identidad externa')} · ${c.assistantEnabled ? 'Asistente activo' : 'Atención humana'}</span></div></div><div class="message-tools"><button class="icon-button" title="Marcar leído">✓</button><button class="icon-button" id="handoff-button" title="Derivar">↗</button></div></div><div class="messages" id="messages">${c.messages.length ? '<div class="date-divider">HOY</div>' + c.messages.map(messageBubble).join('') : '<div class="empty-state">Todavía no hay mensajes en esta conversación.</div>'}</div><div class="composer"><textarea id="manual-message" placeholder="Escribí una respuesta manual…"></textarea><button class="button" id="send-manual">Enviar</button></div>` : '<div class="empty-state">Elegí una conversación</div>'}</div><aside class="context-pane">${c ? `<div class="context-section profile"><div class="avatar">${first}</div><strong>${esc(c.contact?.name || 'Contacto')}</strong><span>${esc(c.contact?.phone || c.externalUserId || 'Sin identificación')}</span></div><div class="context-section"><h3 class="context-title">Estado</h3><div class="switch-row"><span>Asistente activo</span><button class="switch ${c.assistantEnabled ? 'on' : ''}" id="assistant-switch"><i></i></button></div><div class="detail-row"><span>Canal</span><strong>${esc(channelLabel(c.channel))}</strong></div><div class="detail-row"><span>Asignado</span><select id="assignment-select" style="max-width:130px"><option value="">Sin asignar</option>${operators.map((operator) => `<option value="${operator.id}" ${c.assignedTo === operator.id ? 'selected' : ''}>${esc(operator.name)}</option>`).join('')}</select></div></div><div class="context-section"><h3 class="context-title">Etiquetas</h3><div class="bubble-tools">${(c.contact?.tags || []).map((tag) => `<button class="tool-chip" data-tag-remove="${esc(tag)}">${esc(tag)} ×</button>`).join('')}</div><div style="display:flex;gap:6px;margin-top:9px"><input id="tag-input" placeholder="Nueva etiqueta" style="min-width:0;flex:1" /><button class="button secondary" id="add-tag">Agregar</button></div></div><div class="context-section"><h3 class="context-title">Notas internas</h3><div class="stack">${notes.slice(-4).map((note) => `<div class="sim-note"><strong>${esc(note.author)}</strong><br>${esc(note.text)}<br><small>${fmtDate(note.createdAt)}</small></div>`).join('') || '<span class="muted" style="font-size:11px">Todavía no hay notas.</span>'}</div><textarea id="note-input" placeholder="Agregar una nota visible solo para el equipo…" style="margin-top:9px"></textarea><button class="button secondary" id="add-note" style="margin-top:7px">Guardar nota</button></div><div class="context-section"><h3 class="context-title">Acciones</h3><div class="stack"><button class="button secondary" id="takeover-button">Tomar conversación</button><button class="button lime" id="reactivate-button">Reactivar asistente</button></div></div>` : ''}</aside></section>`;
  return original;
}

function metaReviewEvidence(conversation) {
  const messages = Array.isArray(conversation?.messages) ? conversation.messages : [];
  const outbound = [...messages].reverse().find((message) => message.direction === 'outbound' && message.source === 'assistant');
  const tools = [...new Map(messages.flatMap((message) => Array.isArray(message.toolCalls) ? message.toolCalls : []).map((tool) => [tool.name, tool])).values()];
  const products = messages.flatMap((message) => Array.isArray(message.productRefs) ? message.productRefs : []).filter((item) => item && typeof item === 'object' && (item.name || item.url));
  const uniqueProducts = products.filter((product, index, list) => list.findIndex((item) => `${item.id || ''}:${item.url || ''}` === `${product.id || ''}:${product.url || ''}`) === index).slice(0, 4);
  const delivery = outbound?.status || 'Sin respuesta saliente en este hilo';
  const provider = outbound?.provider || 'Proveedor no informado por el backend';
  return `<section class="meta-review-evidence" aria-label="Evidencia del flujo real"><div class="meta-review-evidence-head"><div><span class="meta-review-kicker">EVIDENCIA DEL FLUJO</span><strong>Datos observados en esta conversación</strong></div><span class="tag green">Sin simulación</span></div><div class="meta-review-evidence-grid"><div><span class="meta-review-label">Proveedor</span><strong>${esc(provider)}</strong></div><div><span class="meta-review-label">Último estado</span><strong>${esc(delivery)}</strong></div><div><span class="meta-review-label">Herramientas</span><strong>${tools.length ? tools.map((tool) => esc(tool.name)).join(' · ') : 'No registradas'}</strong></div></div>${uniqueProducts.length ? `<div class="meta-review-products"><span class="meta-review-label">Productos referenciados por la respuesta</span><div>${uniqueProducts.map((product) => `<a href="${esc(product.url || '#')}" target="_blank" rel="noreferrer">${esc(product.name || 'Producto verificado')} <span>↗</span></a>`).join('')}</div></div>` : '<p class="meta-review-empty">Este hilo todavía no contiene productos referenciados por el asistente.</p>'}</section>`;
}

function omnichannelInboxView() {
  const c = state.selectedConversation;
  const first = (c?.contact?.name || '?').split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  const operators = state.operators || [];
  const statusLabel = { open: 'Abierta', pending: 'Pendiente', human: 'Atención humana', resolved: 'Resuelta', closed: 'Cerrada' }[c?.status] || 'Abierta';
  const modeLabel = c?.humanState === 'pending' ? 'Pendiente de humano' : c?.humanState === 'human' ? 'Operador' : c?.assistantEnabled ? 'Asistente activo' : 'Asistente pausado';
  const technical = c?.technicalError ? `<div class="sim-note" style="margin:10px 14px;background:#fff0e6;border-color:#f2d2bc;color:#8e5b37"><strong>Error técnico ${esc(c.technicalError.kind || '')}</strong>${c.technicalError.message ? ` · ${esc(c.technicalError.message)}` : ''}<br><span>El fallo técnico queda separado del estado de atención humana.</span></div>` : '';
  const identities = state.metaReview ? '<span class="muted">Identidad protegida para la grabación. La autorización se conserva en el backend.</span>' : (c?.profile?.identities || c?.contact?.identities || []).map((identity) => `<div class="detail-row"><span>${esc(channelLabel(identity.channel))}</span><strong class="mono">${esc(identity.externalUserId)}</strong></div>`).join('') || '<span class="muted">Sin identificadores adicionales.</span>';
  const products = (c?.profile?.productsMentioned || []).map((product) => { const label = product && typeof product === 'object' ? product.name || product.productName || product.productId || '' : product; return `<span class="tag">${esc(label)}</span>`; }).join(' ') || '<span class="muted">Todavía no hay productos registrados.</span>';
  const preferences = (c?.profile?.preferences || []).map((preference) => `<span class="tag">${esc(preference)}</span>`).join(' ') || '<span class="muted">Sin preferencias registradas.</span>';
  const tags = (c?.contact?.tags || []).map((tag) => `<button class="tool-chip" data-tag-remove="${esc(tag)}">${esc(tag)} ×</button>`).join('');
  const sourceLabel = c?.simulated ? 'Simulación local · sin proveedor externo' : 'Canal conectado';
  const listTitle = state.metaReview ? 'Conversación de Instagram' : 'Conversaciones';
  const listSubtitle = state.metaReview ? 'Solo el canal autorizado para esta revisión.' : 'Atención omnicanal en una sola vista.';
  const headerIdentity = state.metaReview ? 'Cuenta de prueba autorizada' : (c?.contact?.phone || c?.externalUserId || 'Identidad externa');
  const action = state.metaReview ? '<span class="review-mode-chip">Vista Meta Review</span>' : '<button class="button secondary" id="simulate-new">＋ Simular mensaje</button>';
  const channelOptions = state.metaReview ? state.channels.filter((channel) => channel.id === 'instagram') : state.channels.filter((channel) => channel.id !== 'simulator');
  return `${shell(state.metaReview ? 'Instagram Direct' : 'Bandeja de conversaciones', state.metaReview ? 'Seguimiento de una conversación real, desde el DM hasta la respuesta comercial.' : 'Atendé WhatsApp, Instagram, Messenger y Webchat desde una vista propia.', action)}<section class="inbox-layout ${state.metaReview ? 'meta-review-inbox' : ''}"><div class="conversation-list"><div class="inbox-pane-title"><div><h2>${listTitle}</h2><span class="inbox-list-subtitle">${listSubtitle}</span></div><span class="count-label">${state.conversations.length} en vista</span></div><div class="conversation-search"><input id="conversation-search" value="${esc(state.search)}" placeholder="Buscar en Instagram…" /><select id="channel-filter" style="width:100%;height:30px;margin-top:7px;border:1px solid var(--line);border-radius:7px;padding:0 8px;font-size:10px;background:#fff" ${state.metaReview ? 'disabled' : ''}>${state.metaReview ? '<option value="instagram" selected>Instagram Direct</option>' : `<option value="">Todos los canales</option>${channelOptions.map((channel) => `<option value="${channel.id}" ${state.channelFilter === channel.id ? 'selected' : ''}>${esc(channel.label)}</option>`).join('')}<option value="simulator" ${state.channelFilter === 'simulator' ? 'selected' : ''}>Simulador</option>`}</select></div><div id="conversation-list-items">${state.conversations.map(conversationRow).join('')}</div></div><div class="message-pane">${c ? `${technical}<div class="conversation-header"><div class="contact-heading"><div class="avatar">${first}</div><div><strong>${esc(c.contact?.name || 'Contacto')}</strong><span>${esc(channelLabel(c.channel))} · ${esc(headerIdentity)} · ${esc(modeLabel)}</span></div></div><div class="message-tools"><button class="icon-button" id="mark-read-button" title="Marcar leído" aria-label="Marcar leído">✓</button><button class="icon-button" id="handoff-button" title="Derivar a una persona" aria-label="Derivar">↗</button></div></div>${state.metaReview ? metaReviewEvidence(c) : ''}<div class="messages" id="messages">${c.messages.length ? '<div class="date-divider">HOY</div>' + c.messages.map(messageBubble).join('') : '<div class="empty-state">Todavía no hay mensajes en esta conversación.</div>'}</div><button class="new-messages-indicator" id="new-messages-indicator" type="button" hidden>Mensaje nuevo · bajar</button><div class="composer"><textarea id="manual-message" placeholder="Escribí una respuesta manual…"></textarea><button class="button" id="send-manual">Enviar</button></div>` : '<div class="empty-state">Elegí una conversación</div>'}</div><aside class="context-pane">${c ? `<div class="context-section profile"><div class="avatar">${first}</div><strong>${esc(c.contact?.name || 'Contacto')}</strong><span>${esc(headerIdentity)}</span><span class="muted">${esc(sourceLabel)}</span></div><div class="context-section"><h3 class="context-title">Estado</h3><div class="switch-row"><span>Asistente activo</span><button class="switch ${c.assistantEnabled ? 'on' : ''}" id="assistant-switch" aria-label="${c.assistantEnabled ? 'Pausar asistente' : 'Reactivar asistente'}"><i></i></button></div><div class="detail-row"><span>Estado</span><strong>${esc(statusLabel)}</strong></div><div class="detail-row"><span>Modo</span><strong>${esc(modeLabel)}</strong></div><div class="detail-row"><span>Última interacción</span><strong>${fmtDate(c.updatedAt)}</strong></div><div class="detail-row"><span>Asignado</span><select id="assignment-select" style="max-width:130px"><option value="">Sin asignar</option>${operators.map((operator) => `<option value="${esc(operator.id)}" ${c.assignedTo === operator.id ? 'selected' : ''}>${esc(operator.name)}</option>`).join('')}</select></div></div><div class="context-section"><h3 class="context-title">Identidades</h3>${identities}</div><div class="context-section"><h3 class="context-title">Resumen</h3><p class="muted" style="font-size:11px;line-height:1.55;margin:0">${esc(c.summary || 'El asistente todavía no generó un resumen.')}</p></div><div class="context-section"><h3 class="context-title">Productos mencionados</h3><div class="bubble-tools">${products}</div><h3 class="context-title" style="margin-top:12px">Preferencias conocidas</h3><div class="bubble-tools">${preferences}</div></div><div class="context-section"><h3 class="context-title">Etiquetas</h3><div class="bubble-tools">${tags || '<span class="muted">Sin etiquetas.</span>'}</div><div style="display:flex;gap:6px;margin-top:9px"><input id="tag-input" placeholder="Nueva etiqueta" style="min-width:0;flex:1" /><button class="button secondary" id="add-tag">Agregar</button></div></div><div class="context-section"><h3 class="context-title">Notas internas</h3><div class="stack">${(c.notes || []).slice(-4).map((note) => `<div class="sim-note"><strong>${esc(note.author)}</strong><br>${esc(note.text)}<br><small>${fmtDate(note.createdAt)}</small></div>`).join('') || '<span class="muted" style="font-size:11px">Todavía no hay notas.</span>'}</div><textarea id="note-input" placeholder="Agregar una nota visible solo para el equipo…" style="margin-top:9px"></textarea><button class="button secondary" id="add-note" style="margin-top:7px">Guardar nota</button></div><div class="context-section"><h3 class="context-title">Gestión</h3><div class="stack"><button class="button secondary" id="takeover-button">Tomar conversación</button><button class="button secondary" id="pause-button">Pausar IA</button><button class="button lime" id="reactivate-button">Reactivar asistente</button><button class="button secondary" id="resolve-button">Marcar resuelta</button><button class="button secondary" id="reopen-button">Reabrir</button></div></div>` : ''}</aside></section>`;
}

inboxView = omnichannelInboxView;

async function refreshSelectedConversation() {
  if (!state.selectedId) return;
  const requestVersion = ++viewRequestVersion;
  const conversationId = state.selectedId;
  try {
    const conversation = await api(`/conversations/${conversationId}`);
    const notes = await api(`/conversations/${conversationId}/notes`).catch(() => []);
    const normalizedConversation = normalizeConversationPayload({ ...conversation, notes }, { conversationId, endpoint: `/api/conversations/${conversationId}` });
    if (requestVersion !== viewRequestVersion || state.selectedId !== conversationId) return;
    state.selectedConversation = normalizedConversation;
    render();
  } catch (error) {
    if (requestVersion !== viewRequestVersion || state.selectedId !== conversationId) return;
    state.selectedConversation = null;
    toast(`No se pudo abrir la conversación: ${error.message}`);
    render();
  }
}
selectConversation = async (id) => { state.selectedId = id; await refreshSelectedConversation(); setTimeout(() => { const messages = $('#messages'); if (messages) messages.scrollTop = messages.scrollHeight; }, 0); };

document.addEventListener('change', async (event) => {
  if (event.target.id !== 'assignment-select' || !state.selectedId) return;
  await api(`/conversations/${state.selectedId}`, { method: 'POST', body: JSON.stringify({ action: 'assign', operatorId: event.target.value }) });
  await refreshSelectedConversation(); toast('Asignación actualizada');
});

document.addEventListener('click', async (event) => {
  const retry = event.target.closest('[data-retry-message]');
  if (retry && state.selectedId) { retry.disabled = true; try { await api(`/conversations/${state.selectedId}`, { method: 'POST', body: JSON.stringify({ action: 'retry-delivery', messageId: retry.dataset.retryMessage }) }); await refreshSelectedConversation(); toast('Reintento encolado'); } catch (error) { toast(error.message); } finally { retry.disabled = false; } return; }
  const removeTag = event.target.closest('[data-tag-remove]');
  if (removeTag && state.selectedId) { await api(`/conversations/${state.selectedId}`, { method: 'POST', body: JSON.stringify({ action: 'remove-tag', tag: removeTag.dataset.tagRemove }) }); await refreshSelectedConversation(); toast('Etiqueta quitada'); return; }
  if (event.target.id === 'add-tag' && state.selectedId) { const input = $('#tag-input'); if (!input?.value.trim()) return; await api(`/conversations/${state.selectedId}`, { method: 'POST', body: JSON.stringify({ action: 'add-tag', tag: input.value.trim() }) }); await refreshSelectedConversation(); toast('Etiqueta agregada'); return; }
  if (event.target.id === 'add-note' && state.selectedId) { const input = $('#note-input'); if (!input?.value.trim()) return; await api(`/conversations/${state.selectedId}`, { method: 'POST', body: JSON.stringify({ action: 'add-note', text: input.value.trim() }) }); await refreshSelectedConversation(); toast('Nota interna guardada'); }
  if (event.target.id === 'customer-add-note' && state.selectedCustomerId) { const input = $('#customer-note-input'); if (!input?.value.trim()) return; await api(`/customers/${state.selectedCustomerId}`, { method: 'POST', body: JSON.stringify({ action: 'add-note', text: input.value.trim() }) }); state.selectedCustomer = await api(`/customers/${state.selectedCustomerId}`); render(); toast('Nota de cliente guardada'); }
});
