import { createWhatsAppCloudAdapter } from './whatsapp.js';
import { createInstagramAdapter } from './instagram.js';
import { createMessengerAdapter } from './messenger.js';
import { createWebchatAdapter } from './webchat.js';
import { createSimulatorAdapter } from './simulator.js';
import { loadState } from '../store.js';

const registry = new Map([
  ['whatsapp', createWhatsAppCloudAdapter()],
  ['instagram', createInstagramAdapter()],
  ['messenger', createMessengerAdapter()],
  ['webchat', createWebchatAdapter()],
  ['simulator', createSimulatorAdapter()],
]);

export function getChannelAdapter(channel) { return registry.get(channel) || null; }
export function listChannelAdapters() { return [...registry.values()]; }
export function getChannelCatalog() { const integrations = loadState().integrations || {}; return listChannelAdapters().map((adapter) => { const diagnostics = adapter.diagnostics?.() || null; return { id: adapter.id, label: adapter.label, kind: adapter.kind, status: adapter.status, enabled: integrations[adapter.id]?.enabled !== false, connectionStatus: diagnostics?.connectionStatus || 'not_configured', capabilities: adapter.capabilities, description: adapter.description || null, webhookPath: adapter.webhookPath || null, diagnostics }; }); }
