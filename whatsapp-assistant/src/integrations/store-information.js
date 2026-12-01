import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

const manifestPath = path.resolve(config.root, '../build/horizon-fit/store.public.json');
const publicStore = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
const apiOrigin = (config.wooCommerce.storeUrl || publicStore.apiOrigin || '').replace(/\/$/, '');
const storefrontOrigin = (publicStore.storefrontOrigin || config.wooCommerce.storeUrl || '').replace(/\/$/, '');
const normalize = (value = '') => String(value).toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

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
      content: String(page.content).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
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
