import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const baseUrl = process.env.REVIEW_URL || 'http://localhost:3358/';
const username = process.env.REVIEW_USERNAME || 'visual-review';
const password = process.env.REVIEW_PASSWORD || 'local-review-only';
const outputDir = path.resolve('output/design-review');
const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 1024, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
];
const sections = [
  ['overview', 'Overview'],
  ['inbox', 'Conversaciones'],
  ['customers', 'Clientes'],
  ['knowledge', 'Base de conocimiento'],
  ['semantic-catalog', 'Catálogo semántico'],
  ['commerce', 'Operación comercial'],
  ['leads', 'Leads'],
  ['opportunities', 'Oportunidades'],
  ['tasks', 'Tareas'],
  ['automations', 'Automatizaciones'],
  ['playground', 'Playground'],
  ['whatsapp', 'Canal WhatsApp'],
  ['channels', 'Canales'],
  ['settings', 'Configuración'],
];

const slug = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

await fs.rm(outputDir, { recursive: true, force: true });
await fs.mkdir(outputDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: viewports[0], locale: 'es-AR', colorScheme: 'light' });
const page = await context.newPage();
const consoleErrors = [];
const failedRequests = [];
page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
page.on('pageerror', (error) => consoleErrors.push(error.message));
page.on('requestfailed', (request) => failedRequests.push({ url: request.url(), error: request.failure()?.errorText || 'unknown' }));

await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(600);
console.log('loaded');
const loginForm = page.locator('#hf-login-form');
if (await loginForm.count()) {
  await loginForm.locator('input[name="username"]').fill(username);
  await loginForm.locator('input[name="password"]').fill(password);
  await loginForm.getByRole('button', { name: 'Ingresar' }).click();
  await page.waitForTimeout(500);
  console.log('authenticated');
}
await page.locator('#main-content').waitFor({ state: 'attached' });
await page.waitForTimeout(2500);

const captures = [];
for (const [view, label] of sections) {
  console.log(`capturing ${view}`);
  await page.setViewportSize({ width: viewports[0].width, height: viewports[0].height });
  const navButton = page.locator(`button[data-view="${view}"]`).first();
  await navButton.click();
  await page.waitForTimeout(250);
  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.waitForTimeout(180);
    const fileName = `${slug(view)}-${viewport.name}.png`;
    const filePath = path.join(outputDir, fileName);
    console.log(`  ${viewport.name}`);
    try {
      await page.screenshot({ path: filePath, fullPage: true, timeout: 12000 });
    } catch (error) {
      console.log(`  full page capture failed for ${view}/${viewport.name}; using viewport capture`);
      await page.screenshot({ path: filePath, fullPage: false, timeout: 12000 });
    }
    captures.push({ view, label, viewport: viewport.name, width: viewport.width, height: viewport.height, file: fileName, title: await page.title() });
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  url: baseUrl,
  sections: sections.map(([view, label]) => ({ view, label })),
  viewports,
  captures,
  consoleErrors: [...new Set(consoleErrors)],
  failedRequests,
};
await fs.writeFile(path.join(outputDir, 'report.json'), JSON.stringify(report, null, 2));

const cards = captures.map((capture) => `<figure><a href="${capture.file}"><img loading="lazy" src="${capture.file}" alt="${capture.label}, vista ${capture.viewport}"></a><figcaption>${capture.label} · ${capture.viewport} · ${capture.width}×${capture.height}</figcaption></figure>`).join('');
const status = report.consoleErrors.length || report.failedRequests.length
  ? `<p class="warning">Se detectaron ${report.consoleErrors.length} errores de consola y ${report.failedRequests.length} solicitudes fallidas. Ver <a href="report.json">report.json</a>.</p>`
  : '<p class="ok">Sin errores de consola ni solicitudes fallidas durante el recorrido.</p>';
const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Horizon Assistant · revisión visual</title><style>body{margin:0;background:#f5f4f0;color:#171918;font:14px system-ui,sans-serif;padding:32px}main{max-width:1500px;margin:auto}h1{margin:0 0 8px}p{color:#697066}.ok,.warning{padding:12px 14px;border-radius:8px;background:#e4f4df}.warning{background:#fceddf}.gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:20px;margin-top:24px}figure{margin:0;background:#fff;border:1px solid #e6e5df;border-radius:12px;padding:10px;box-shadow:0 10px 24px #1719180d}img{display:block;width:100%;height:auto;border-radius:8px}figcaption{font-size:12px;padding:10px 2px 2px;color:#697066}@media(max-width:600px){body{padding:16px}}</style></head><body><main><h1>Revisión visual local</h1><p>Horizon Assistant · ${new Date().toLocaleString('es-AR')} · <a href="${baseUrl}">${baseUrl}</a></p>${status}<section class="gallery">${cards}</section></main></body></html>`;
await fs.writeFile(path.join(outputDir, 'index.html'), html);
await browser.close();
console.log(JSON.stringify({ outputDir, captures: captures.length, consoleErrors: report.consoleErrors.length, failedRequests: report.failedRequests.length }, null, 2));
