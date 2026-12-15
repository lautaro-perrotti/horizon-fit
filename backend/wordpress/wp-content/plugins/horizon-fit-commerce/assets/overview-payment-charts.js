(function () {
  'use strict';
  const config = window.hfOverviewPaymentCharts;
  if (!config) return;
  const colors = ['#2563a6', '#7b3fb2', '#07977d', '#e38b26', '#cf5576', '#65758b'];
  const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
  const number = new Intl.NumberFormat('es-AR');
  const svgNS = 'http://www.w3.org/2000/svg';
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const svg = (tag, attrs) => {
    const node = document.createElementNS(svgNS, tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
    return node;
  };

  function card(title, subtitle) {
    const container = el('section', 'hf-overview-chart-card');
    container.append(el('h3', '', title), el('p', 'hf-overview-chart-subtitle', subtitle));
    return container;
  }

  function donutChart(groups, total, count) {
    const panel = card('Facturación por medio de pago', 'Importe de los pedidos aprobados');
    if (!groups.length) {
      panel.append(el('p', 'hf-overview-empty', 'No hay ventas en este período.'));
      return panel;
    }
    const body = el('div', 'hf-overview-donut-body');
    const chart = svg('svg', { viewBox: '0 0 220 220', role: 'img', 'aria-label': 'Distribución de ventas por medio de pago' });
    chart.append(svg('circle', { cx: 110, cy: 110, r: 77, fill: 'none', stroke: '#edf0f4', 'stroke-width': 28 }));
    const circumference = 2 * Math.PI * 77;
    let offset = 0;
    groups.forEach((group, index) => {
      const fraction = total ? group.amount / total : 0;
      const segment = svg('circle', {
        cx: 110, cy: 110, r: 77, fill: 'none', stroke: colors[index % colors.length],
        'stroke-width': 28, 'stroke-dasharray': `${Math.max(0, fraction * circumference - 2)} ${circumference}`,
        'stroke-dashoffset': -offset, transform: 'rotate(-90 110 110)'
      });
      segment.append(svg('title', {}));
      segment.firstChild.textContent = `${group.label}: ${money.format(group.amount)} (${group.orders} pedidos)`;
      chart.append(segment);
      offset += fraction * circumference;
    });
    const sum = svg('text', { x: 110, y: 105, 'text-anchor': 'middle', 'font-size': 22, 'font-weight': 700, fill: '#1d2327' });
    sum.textContent = money.format(total);
    const caption = svg('text', { x: 110, y: 128, 'text-anchor': 'middle', 'font-size': 12, fill: '#667085' });
    caption.textContent = `${number.format(count)} pedidos`;
    chart.append(sum, caption);
    body.append(chart);
    const legend = el('div', 'hf-overview-legend');
    groups.forEach((group, index) => {
      const row = el('div', 'hf-overview-legend-row');
      const name = el('span', 'hf-overview-legend-name', group.label);
      const dot = el('i', 'hf-overview-dot');
      dot.style.background = colors[index % colors.length];
      name.prepend(dot);
      row.append(name, el('strong', '', money.format(group.amount)), el('small', '', `${group.orders} pedidos · ${total ? Math.round(group.amount / total * 100) : 0}%`));
      legend.append(row);
    });
    body.append(legend);
    panel.append(body);
    return panel;
  }

  function barChart(groups) {
    const panel = card('Ventas por medio y cuotas', 'Importe y cantidad de pedidos según el plan utilizado');
    if (!groups.length) {
      panel.append(el('p', 'hf-overview-empty', 'No hay ventas en este período.'));
      return panel;
    }
    const max = Math.max(...groups.map((item) => item.amount), 1);
    const body = el('div', 'hf-overview-bars');
    groups.forEach((group, index) => {
      const row = el('div', 'hf-overview-bar-row');
      const top = el('div', 'hf-overview-bar-meta');
      top.append(el('span', '', group.label), el('strong', '', money.format(group.amount)));
      const graphic = svg('svg', { viewBox: '0 0 600 22', preserveAspectRatio: 'none', role: 'img', 'aria-label': `${group.label}: ${money.format(group.amount)}` });
      graphic.append(svg('rect', { x: 0, y: 2, width: 600, height: 18, rx: 5, fill: '#edf0f4' }));
      graphic.append(svg('rect', { x: 0, y: 2, width: Math.max(3, group.amount / max * 600), height: 18, rx: 5, fill: colors[index % colors.length] }));
      row.append(top, graphic, el('small', '', `${number.format(group.orders)} ${group.orders === 1 ? 'pedido' : 'pedidos'}`));
      body.append(row);
    });
    panel.append(body);
    return panel;
  }

  async function load(host) {
    const from = host.querySelector('[name="hf-from"]').value;
    const to = host.querySelector('[name="hf-to"]').value;
    const content = host.querySelector('.hf-overview-chart-grid');
    content.replaceChildren(el('p', 'hf-overview-loading', 'Cargando gráficos de pagos…'));
    const url = new URL(config.ajaxUrl);
    Object.entries({ action: 'hf_overview_payment_charts', nonce: config.nonce, from, to }).forEach(([key, value]) => url.searchParams.set(key, value));
    try {
      const response = await fetch(url, { credentials: 'same-origin' });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.data?.message || 'No se pudieron cargar los pagos.');
      const data = result.data;
      content.replaceChildren(donutChart(data.methods, data.total, data.count), barChart(data.plans));
    } catch (error) {
      content.replaceChildren(el('p', 'hf-overview-error', error.message));
    }
  }

  function mount() {
    if (!new URLSearchParams(location.search).get('path')?.startsWith('/analytics/overview')) return;
    if (document.querySelector('#hf-overview-payment-charts')) return;
    const headings = [...document.querySelectorAll('.woocommerce-layout__main h1, .woocommerce-layout__main h2, .woocommerce-layout__main h3')];
    const heading = headings.find((item) => item.textContent.trim() === 'Charts');
    if (!heading) return;
    const host = el('section', 'hf-overview-payment-charts');
    host.id = 'hf-overview-payment-charts';
    const header = el('div', 'hf-overview-payment-header');
    header.append(el('h2', '', 'Pagos y cuotas'));
    const controls = el('div', 'hf-overview-payment-controls');
    const from = el('input'); from.type = 'date'; from.name = 'hf-from'; from.value = config.monthStart; from.setAttribute('aria-label', 'Desde');
    const to = el('input'); to.type = 'date'; to.name = 'hf-to'; to.value = config.today; to.setAttribute('aria-label', 'Hasta');
    const button = el('button', 'components-button is-secondary', 'Actualizar'); button.type = 'button';
    button.addEventListener('click', () => load(host));
    const link = el('a', 'components-button is-secondary', 'Ver detalle'); link.href = config.reportUrl;
    controls.append(el('span', '', 'Desde'), from, el('span', '', 'Hasta'), to, button, link);
    header.append(controls);
    host.append(header, el('div', 'hf-overview-chart-grid'));
    const section = heading.parentElement;
    section.parentElement.insertBefore(host, section);
    load(host);
  }

  const observer = new MutationObserver(() => mount());
  observer.observe(document.body, { childList: true, subtree: true });
  mount();
})();
