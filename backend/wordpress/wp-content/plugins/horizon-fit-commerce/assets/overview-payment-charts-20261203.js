(function () {
  'use strict';

  const config = window.hfOverviewPaymentCharts;
  if (!config) return;

  const colors = ['#2563a6', '#7b3fb2', '#07977d', '#e38b26', '#cf5576', '#65758b'];
  const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
  const number = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const value = (item, key) => Number(item && item[key]) || 0;

  function metricCard(title, metric, note, modifier) {
    const card = el('article', `hf-overview-metric-card${modifier ? ` ${modifier}` : ''}`);
    card.append(el('span', 'hf-overview-metric-label', title), el('strong', 'hf-overview-metric-value', metric));
    if (note) card.append(el('small', 'hf-overview-metric-note', note));
    return card;
  }

  function panel(title, subtitle, modifier) {
    const card = el('section', `hf-overview-chart-card${modifier ? ` ${modifier}` : ''}`);
    card.append(el('h3', 'hf-overview-chart-title', title));
    if (subtitle) card.append(el('p', 'hf-overview-chart-subtitle', subtitle));
    return card;
  }

  function empty(message) {
    return el('p', 'hf-overview-empty', message);
  }

  function horizontalBars(groups, valueKey, formatter, options) {
    const opts = options || {};
    const visible = (groups || []).filter((group) => value(group, valueKey) > 0);
    if (!visible.length) return empty(opts.empty || 'No hay datos para mostrar.');

    const max = Math.max(...visible.map((group) => value(group, valueKey)), 1);
    const body = el('div', 'hf-overview-bars');
    visible.forEach((group, index) => {
      const row = el('div', 'hf-overview-bar-row');
      const meta = el('div', 'hf-overview-bar-meta');
      meta.append(el('span', '', group.label || group.name || 'Sin nombre'), el('strong', '', formatter(value(group, valueKey), group)));
      const track = el('div', 'hf-overview-bar-track');
      const fill = el('i', 'hf-overview-bar-fill');
      fill.style.width = `${Math.max(3, value(group, valueKey) / max * 100)}%`;
      fill.style.background = opts.color || colors[index % colors.length];
      track.append(fill);
      row.append(meta, track);
      if (opts.detail) row.append(el('small', 'hf-overview-bar-detail', opts.detail(group)));
      body.append(row);
    });
    return body;
  }

  function monthlyChart(months, year) {
    const card = panel('Facturación mensual', `Facturación aprobada por mes · ${year}`, 'hf-overview-chart-card--monthly');
    const values = months || [];
    const max = Math.max(...values.map((month) => value(month, 'amount')), 1);
    const chart = el('div', 'hf-overview-month-bars');

    values.forEach((month) => {
      const column = el('div', 'hf-overview-month-column');
      const barArea = el('div', 'hf-overview-month-bar-area');
      const bar = el('i', 'hf-overview-month-bar');
      const amount = value(month, 'amount');
      bar.style.height = `${amount ? Math.max(5, amount / max * 100) : 2}%`;
      bar.title = `${month.label}: ${money.format(amount)}`;
      bar.setAttribute('aria-label', `${month.label}: ${money.format(amount)}`);
      barArea.append(bar);
      column.append(barArea, el('strong', 'hf-overview-month-amount', amount ? money.format(amount) : '—'), el('span', 'hf-overview-month-label', month.label.slice(0, 3)));
      chart.append(column);
    });
    card.append(chart);
    return card;
  }

  function monthlySalesChart(months, year) {
    const card = panel('Cantidad de ventas mensual', `Pedidos aprobados por mes · ${year}`, 'hf-overview-chart-card--monthly');
    const values = months || [];
    const max = Math.max(...values.map((month) => value(month, 'orders')), 1);
    const chart = el('div', 'hf-overview-month-bars');

    values.forEach((month) => {
      const column = el('div', 'hf-overview-month-column');
      const barArea = el('div', 'hf-overview-month-bar-area');
      const bar = el('i', 'hf-overview-month-bar');
      const orders = value(month, 'orders');
      bar.style.height = `${orders ? Math.max(5, orders / max * 100) : 2}%`;
      bar.title = `${month.label}: ${number.format(orders)} ${orders === 1 ? 'venta' : 'ventas'}`;
      bar.setAttribute('aria-label', `${month.label}: ${number.format(orders)} ${orders === 1 ? 'venta' : 'ventas'}`);
      bar.style.background = '#07977d';
      barArea.append(bar);
      column.append(barArea, el('strong', 'hf-overview-month-amount', orders ? number.format(orders) : '—'), el('span', 'hf-overview-month-label', month.label.slice(0, 3)));
      chart.append(column);
    });
    card.append(chart);
    return card;
  }

  function productChart(products) {
    const card = panel('Unidades vendidas por producto', 'Ordenado de mayor a menor. Elegí ver el top 10 o todo el catálogo.', 'hf-overview-chart-card--catalog');
    const header = el('div', 'hf-overview-chart-toolbar');
    const label = el('label', 'hf-overview-select-label', 'Mostrar');
    const select = el('select', 'hf-overview-product-range');
    [['10', 'Top 10'], ['all', 'Todos']].forEach(([optionValue, optionLabel]) => {
      const option = el('option', '', optionLabel);
      option.value = optionValue;
      select.append(option);
    });
    label.append(select);
    header.append(label);
    card.append(header);

    const content = el('div', 'hf-overview-product-chart');
    const render = () => {
      const limit = select.value === 'all' ? products.length : 10;
      content.replaceChildren(horizontalBars(products.slice(0, limit), 'units', (amount) => number.format(amount), {
        color: '#2563a6',
        empty: 'No hay productos vendidos en este período.',
        detail: (product) => `${number.format(value(product, 'orders'))} ${value(product, 'orders') === 1 ? 'pedido' : 'pedidos'} · ${money.format(value(product, 'revenue'))}`,
      }));
    };
    select.addEventListener('change', render);
    card.append(content);
    render();
    return card;
  }

  function categoryChart(categories) {
    const card = panel('Unidades vendidas por categoría', 'Tops, Shorts, Calzas, Camperas y Faldas en el período seleccionado.', 'hf-overview-chart-card--catalog');
    card.append(horizontalBars(categories, 'units', (amount) => number.format(amount), {
      color: '#7b3fb2',
      empty: 'No hay unidades vendidas por categoría en este período.',
      detail: (category) => `${number.format(value(category, 'orders'))} ${value(category, 'orders') === 1 ? 'pedido' : 'pedidos'} · ${money.format(value(category, 'revenue'))}`,
    }));
    return card;
  }

  function zeroStockCard(products) {
    const card = panel('Productos sin stock', 'Productos sin stock disponible en ninguna variante', 'hf-overview-chart-card--zero-sales');
    if (!products || !products.length) {
      card.append(empty('No hay productos con stock 0 para reponer.'));
      return card;
    }
    card.append(el('p', 'hf-overview-zero-sales-count', `${number.format(products.length)} ${products.length === 1 ? 'producto' : 'productos'} para reponer`));
    const list = el('ul', 'hf-overview-zero-sales-list');
    products.forEach((product) => {
      const item = el('li');
      const name = product.edit_url ? el('a', '', product.name) : el('span', '', product.name);
      if (product.edit_url) name.href = product.edit_url;
      item.append(name);
      item.append(el('small', '', product.sku ? `SKU ${product.sku} · Stock 0` : 'Stock 0'));
      list.append(item);
    });
    card.append(list);
    return card;
  }

  function financialCostsCard(financial) {
    const card = panel('Costo financiero de cuotas sin interés', 'Estimación sobre el total de las compras: 11% + IVA en 3 cuotas y 18% + IVA en 6 cuotas. IVA calculado al 21%.');
    const plans = (financial && financial.plans) || [];
    card.append(horizontalBars(plans, 'cost', (amount) => money.format(amount), {
      color: '#7b3fb2',
      empty: 'No hay ventas con 3 o 6 cuotas informadas.',
      detail: (plan) => `${plan.base_rate_label} · ${money.format(value(plan, 'gross'))} facturados · ${number.format(value(plan, 'orders'))} pedidos`,
    }));
    if (financial) {
      card.append(el('div', 'hf-overview-financial-total', `Costo financiero estimado: ${money.format(value(financial, 'total_cost'))}`));
    }
    return card;
  }

  function paymentMethodsCard(methods) {
    const card = panel('Facturación por medio de pago', 'Total facturado por cada medio en el período seleccionado.');
    card.append(horizontalBars(methods, 'amount', (amount) => money.format(amount), {
      color: '#07977d',
      empty: 'No hay ventas en este período.',
      detail: (method) => `${number.format(value(method, 'orders'))} ${value(method, 'orders') === 1 ? 'pedido' : 'pedidos'} · ${number.format(value(method, 'units'))} unidades`,
    }));
    return card;
  }

  function paymentOrdersCard(methods) {
    const card = panel('Cantidad de ventas por medio de pago', 'Cantidad de ventas aprobadas por cada medio en el período seleccionado.');
    card.append(horizontalBars(methods, 'orders', (amount) => number.format(amount), {
      color: '#e38b26',
      empty: 'No hay pedidos en este período.',
      detail: (method) => `${money.format(value(method, 'amount'))} facturados · ${number.format(value(method, 'units'))} unidades`,
    }));
    return card;
  }

  function installmentSalesCard(plans) {
    const card = panel('Facturación por cantidad de cuotas', 'Importe facturado y pedidos aprobados según el plan utilizado.');
    card.append(horizontalBars(plans, 'amount', (amount) => money.format(amount), {
      color: '#65758b',
      empty: 'No hay datos de cuotas en este período.',
      detail: (plan) => `${number.format(value(plan, 'orders'))} ${value(plan, 'orders') === 1 ? 'pedido' : 'pedidos'}`,
    }));
    return card;
  }

  function weekdayCard(weekdays) {
    const card = panel('Pedidos por día de la semana', 'Cantidad de pedidos aprobados según el día de creación.');
    card.append(horizontalBars(weekdays, 'orders', (amount) => number.format(amount), {
      color: '#cf5576',
      empty: 'No hay pedidos en este período.',
      detail: (day) => `${money.format(value(day, 'amount'))} facturados · ${number.format(value(day, 'units'))} unidades`,
    }));
    return card;
  }

  function ordersTable(orders) {
    const card = panel('Pedidos aprobados', 'Detalle operativo del período seleccionado. Se muestran hasta 50 pedidos más recientes.', 'hf-overview-chart-card--wide');
    if (!orders || !orders.length) {
      card.append(empty('No hay pedidos aprobados en este período.'));
      return card;
    }

    const table = el('table', 'hf-overview-table hf-overview-orders-table');
    const head = el('thead');
    const headRow = el('tr');
    ['Pedido', 'Fecha', 'Medio de pago', 'Cuotas', 'Unidades', 'Total', 'Estado'].forEach((label) => headRow.append(el('th', '', label)));
    head.append(headRow);
    const body = el('tbody');
    orders.forEach((order) => {
      const row = el('tr');
      const orderCell = el('td');
      const orderLink = el('a', '', `#${order.number}`);
      orderLink.href = order.edit_url || '#';
      orderCell.append(orderLink);
      const installments = value(order, 'installments') ? `${number.format(value(order, 'installments'))} cuotas` : 'Sin dato';
      row.append(orderCell, el('td', '', order.display_date || '—'), el('td', '', order.method || 'Otro medio de pago'), el('td', '', installments), el('td', '', number.format(value(order, 'units'))), el('td', '', money.format(value(order, 'total'))), el('td', '', order.status || '—'));
      body.append(row);
    });
    table.append(head, body);
    card.append(table);
    return card;
  }

  function render(host, data) {
    const metrics = data.metrics || {};
    const financial = data.financialCosts || {};
    const metricGrid = el('div', 'hf-overview-metrics');
    metricGrid.append(
      metricCard('Cantidad de ventas', number.format(value(metrics, 'sales')), `Año en curso · ${metrics.yearLabel || ''}`),
      metricCard('Total facturado en el día', money.format(value(metrics, 'todayTotal')), 'Hoy'),
      metricCard('Total facturado en el mes', money.format(value(metrics, 'monthTotal')), 'Mes en curso'),
      metricCard('Ticket promedio', money.format(value(metrics, 'ticketAverage')), 'Promedio por venta · año en curso'),
      metricCard('Total facturado en el año', money.format(value(metrics, 'yearTotal')), `Año ${metrics.yearLabel || ''}`),
      metricCard('Cantidad de unidades vendidas', number.format(value(metrics, 'yearUnits')), 'Año en curso'),
      metricCard('Costo financiero', money.format(value(financial, 'total_cost')), '3 y 6 cuotas sin interés', 'hf-overview-metric-card--cost'),
      metricCard('Facturación neta estimada', money.format(value(metrics, 'netTotal')), 'Facturación total − costo financiero', 'hf-overview-metric-card--net')
    );

    const content = el('div', 'hf-overview-dashboard-grid');
    content.append(
      monthlyChart(data.monthly, metrics.yearLabel || data.year || ''),
      monthlySalesChart(data.monthly, metrics.yearLabel || data.year || ''),
      paymentOrdersCard(data.methods),
      paymentMethodsCard(data.methods),
      installmentSalesCard(data.plans),
      financialCostsCard(financial),
      productChart(data.products || []),
      categoryChart(data.categories || []),
      zeroStockCard(data.productZeroStock || []),
      ordersTable(data.orders || [])
    );
    host.querySelector('.hf-overview-dashboard-body').replaceChildren(metricGrid, content);
  }

  async function load(host) {
    const from = host.querySelector('[name="hf-from"]').value;
    const to = host.querySelector('[name="hf-to"]').value;
    const body = host.querySelector('.hf-overview-dashboard-body');
    body.replaceChildren(el('p', 'hf-overview-loading', 'Cargando métricas y gráficos…'));

    const url = new URL(config.ajaxUrl);
    Object.entries({ action: 'hf_overview_payment_charts', nonce: config.nonce, from, to }).forEach(([key, item]) => url.searchParams.set(key, item));
    try {
      const response = await fetch(url, { credentials: 'same-origin' });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.data?.message || 'No se pudieron cargar las métricas.');
      render(host, result.data);
    } catch (error) {
      body.replaceChildren(el('p', 'hf-overview-error', error.message));
    }
  }

  function mount() {
    const onOverview = new URLSearchParams(location.search).get('path')?.startsWith('/analytics/overview');
    document.body.classList.toggle('hf-overview-custom-active', Boolean(onOverview));
    const existing = document.querySelector('#hf-overview-payment-charts');
    if (!onOverview) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;

    const root = document.querySelector('.woocommerce-layout__main');
    if (!root) return;
    const host = el('section', 'hf-overview-payment-charts');
    host.id = 'hf-overview-payment-charts';
    const header = el('div', 'hf-overview-payment-header');
    header.append(el('div', 'hf-overview-payment-heading', el('h2', '', 'Resumen de ventas y pagos')));
    const controls = el('div', 'hf-overview-payment-controls');
    const from = el('input');
    from.type = 'date';
    from.name = 'hf-from';
    from.value = config.yearStart;
    from.setAttribute('aria-label', 'Desde');
    const to = el('input');
    to.type = 'date';
    to.name = 'hf-to';
    to.value = config.today;
    to.setAttribute('aria-label', 'Hasta');
    const button = el('button', 'components-button is-secondary', 'Actualizar');
    button.type = 'button';
    button.addEventListener('click', () => load(host));
    const detail = el('a', 'components-button is-secondary', 'Ver detalle de pedidos');
    detail.href = config.reportUrl;
    controls.append(el('span', '', 'Período'), from, el('span', '', 'a'), to, button, detail);
    header.append(controls);
    host.append(header, el('div', 'hf-overview-dashboard-body'));

    // El tablero general debe ser el primer bloque visible del Overview.
    root.prepend(host);
    load(host);
  }

  const observer = new MutationObserver(mount);
  observer.observe(document.body, { childList: true, subtree: true });
  mount();
})();
