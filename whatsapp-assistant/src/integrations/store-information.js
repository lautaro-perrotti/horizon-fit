import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

const manifestPath = path.resolve(config.root, '../build/horizon-fit/store.public.json');
const publicStore = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
const apiOrigin = (config.wooCommerce.storeUrl || publicStore.apiOrigin || '').replace(/\/$/, '');
const storefrontOrigin = (config.wooCommerce.publicStoreUrl || publicStore.canonicalOrigin || publicStore.storefrontOrigin || config.wooCommerce.storeUrl || '').replace(/\/$/, '');
const normalize = (value = '') => String(value).toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const assistantReturnsPolicy = 'Podés solicitar cambios dentro de los 6 meses de la compra y devoluciones dentro de los 15 días desde la recepción. Para iniciar una solicitud, escribinos con tu número de pedido, la prenda que elegiste y el motivo. Si recibiste un producto distinto o con una falla, adjuntá fotos de la prenda para que podamos revisarlo. En una reposición por falla no se cobra un nuevo envío. En un cambio de talle sí se cobra el envío correspondiente.';

export async function searchStoreInformation(query = '') {
  if (!apiOrigin) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_000);
  try {
    const response = await fetch(`${apiOrigin}/wp-content/uploads/horizon-fit-cache/info-pages.json`, { signal: controller.signal });
    if (!response.ok) throw new Error(`Store information ${response.status}`);
    const pages = await response.json();
    const words = normalize(query).split(/[^a-z0-9]+/).filter((word) => word.length > 3 && !['tienen', 'quiero', 'como', 'cuales', 'saber', 'puedo'].includes(word));
    return Object.entries(pages).filter(([, page]) => page?.content?.trim()).map(([route, page]) => ({
      id: `store:${route}`, tenantId: config.tenantId, title: page.title,
      content: route === '/cambios-y-devoluciones'
        ? assistantReturnsPolicy
        : String(page.content).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
      status: 'published', source: 'storefront_info_page', url: `${storefrontOrigin}${route}/`,
    })).filter((page) => !words.length || words.some((word) => normalize(`${page.title} ${page.content}`).includes(word))).sort((a, b) => {
      const score = (page) => words.reduce((total, word) => total + (normalize(page.title).includes(word) ? 3 : normalize(page.content).includes(word) ? 1 : 0), 0);
      return score(b) - score(a);
    }).slice(0, 4);
  } catch (error) {
    console.error(JSON.stringify({ event: 'store_information_unavailable', reason: error.name || 'error', code: error.cause?.code || null }));
    return [];
  } finally { clearTimeout(timer); }
}

export function mergeKnowledgeSources(live = [], local = [], limit = 4) {
  const merged = [];
  const seen = new Set();
  const liveKeys = new Set(live.map((item) => normalize(item.title || item.id || item.url || '')).filter(Boolean));
  for (const item of [...live, ...local]) {
    const key = normalize(item.title || item.id || item.url || '');
    if (!key || seen.has(key) || item.status !== 'published' || !String(item.content || '').trim()) continue;
    if (merged.length >= limit && liveKeys.has(key)) continue;
    if (merged.length >= limit && !liveKeys.has(key)) {
      const replaceIndex = [...merged].map((candidate) => normalize(candidate.title || candidate.id || candidate.url || '')).findLastIndex((candidateKey) => liveKeys.has(candidateKey));
      if (replaceIndex >= 0) {
        seen.delete(normalize(merged[replaceIndex].title || merged[replaceIndex].id || merged[replaceIndex].url || ''));
        merged.splice(replaceIndex, 1);
      }
    }
    seen.add(key);
    merged.push(item);
  }
  return merged;
}
