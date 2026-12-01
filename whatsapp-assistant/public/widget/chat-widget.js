/* Horizon Fit / Perkor Studio webchat adapter. Contract compatible with chatbot-starter. */
(function () {
  const script = document.currentScript;
  if (!script) return;
  const webhook = script.dataset.webhook || '';
  const clientId = script.dataset.clientId || 'horizon-fit';
  const assistantName = script.dataset.assistantName || 'Horizon Fit';
  const greeting = script.dataset.greeting || `¡Hola! Soy ${assistantName}, la asistente virtual de Horizon Fit. ¿En qué puedo ayudarte?`;
  const color = script.dataset.color || '#92b83e';
  const maxMessages = Number(script.dataset.maxMsgs || 30);
  const storageKey = `perkor-webchat:${clientId}`;
  const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
  const sessionId = saved.sessionId || `${clientId}:${crypto.randomUUID ? crypto.randomUUID() : Date.now()}`;
  let history = Array.isArray(saved.history) ? saved.history : [];
  let leadData = saved.leadData || {};
  let count = Number(saved.count || 0);
  const persist = () => localStorage.setItem(storageKey, JSON.stringify({ sessionId, history: history.slice(-20), leadData, count }));

  const style = document.createElement('style');
  style.textContent = `.pf-chat{position:fixed;right:20px;bottom:20px;z-index:2147483000;font:14px/1.4 system-ui,sans-serif;color:#20231f}.pf-chat *{box-sizing:border-box}.pf-chat button{font:inherit;border:0;cursor:pointer}.pf-toggle{width:58px;height:58px;border-radius:50%;background:${color};color:#fff;box-shadow:0 8px 28px #0003;font-size:24px}.pf-panel{display:none;width:min(360px,calc(100vw - 32px));height:min(560px,calc(100vh - 100px));margin-bottom:12px;border-radius:18px;background:#fff;box-shadow:0 14px 50px #0003;overflow:hidden;border:1px solid #e9ece5}.pf-panel.open{display:flex;flex-direction:column}.pf-head{padding:16px;background:#20231f;color:#fff}.pf-head strong{display:block}.pf-head small{opacity:.7}.pf-messages{flex:1;padding:14px;overflow:auto;background:#f7f8f4}.pf-msg{max-width:84%;padding:10px 12px;margin:8px 0;border-radius:14px;white-space:pre-wrap}.pf-user{margin-left:auto;background:${color};color:#fff;border-bottom-right-radius:4px}.pf-bot{background:#fff;border:1px solid #e6e9df;border-bottom-left-radius:4px}.pf-form{display:flex;gap:8px;padding:10px;border-top:1px solid #e6e9df}.pf-form textarea{resize:none;flex:1;border:1px solid #dfe4d8;border-radius:10px;padding:9px;min-height:40px}.pf-send{width:42px;border-radius:10px;background:${color};color:#fff}.pf-note{font-size:10px;color:#7b8177;padding:0 12px 8px}`;
  document.head.appendChild(style);
  const root = document.createElement('div'); root.className = 'pf-chat';
  root.innerHTML = `<div class="pf-panel"><div class="pf-head"><strong>${assistantName}</strong><small>Atención comercial</small></div><div class="pf-messages"></div><div class="pf-note"></div><form class="pf-form"><textarea rows="1" placeholder="Escribí tu consulta…"></textarea><button class="pf-send" aria-label="Enviar">➤</button></form></div><button class="pf-toggle" aria-label="Abrir chat">✦</button>`;
  document.body.appendChild(root);
  const panel = root.querySelector('.pf-panel'); const messages = root.querySelector('.pf-messages'); const note = root.querySelector('.pf-note'); const form = root.querySelector('form'); const input = root.querySelector('textarea');
  const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
  const add = (role, text) => { const node = document.createElement('div'); node.className = `pf-msg ${role === 'user' ? 'pf-user' : 'pf-bot'}`; node.textContent = text; messages.appendChild(node); messages.scrollTop = messages.scrollHeight; };
  if (history.length) history.forEach((item) => add(item.role === 'user' ? 'user' : 'assistant', item.content)); else { add('assistant', greeting); history.push({ role: 'assistant', content: greeting }); persist(); }
  note.textContent = `${maxMessages - count} mensajes disponibles`;
  root.querySelector('.pf-toggle').addEventListener('click', () => { panel.classList.toggle('open'); if (panel.classList.contains('open')) input.focus(); });
  form.addEventListener('submit', async (event) => {
    event.preventDefault(); const text = input.value.trim(); if (!text || count >= maxMessages || !webhook) return;
    input.value = ''; count += 1; add('user', text); history.push({ role: 'user', content: text }); note.textContent = `${maxMessages - count} mensajes disponibles`; persist();
    const pending = document.createElement('div'); pending.className = 'pf-msg pf-bot'; pending.textContent = 'Escribiendo…'; messages.appendChild(pending); messages.scrollTop = messages.scrollHeight;
    try {
      const response = await fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId, sessionId, message: text, history: history.slice(-12), leadData }) });
      const data = await response.json(); pending.remove(); if (!response.ok) throw new Error(data.error || 'chat_error');
      const reply = data.reply || 'Gracias por escribirnos. Una persona del equipo te responderá pronto.'; add('assistant', reply); history.push({ role: 'assistant', content: reply }); if (data.leadData) leadData = data.leadData; persist();
    } catch { pending.remove(); add('assistant', 'No pude conectar ahora. Intentá nuevamente en un momento.'); }
  });
})();
