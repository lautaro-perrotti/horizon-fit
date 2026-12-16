import { createWhatsAppCloudAdapter } from './whatsapp.js';
import { createInstagramAdapter } from './instagram.js';
import { createMessengerAdapter } from './messenger.js';
import { createWebchatAdapter } from './webchat.js';
import { createSimulatorAdapter } from './simulator.js';
import { loadState } from '../store.js';
import { config } from '../config.js';

const registry = new Map([
  ['whatsapp', createWhatsAppCloudAdapter()],
  ['instagram', createInstagramAdapter()],
  ['messenger', createMessengerAdapter()],
  ['webchat', createWebchatAdapter()],
  ['simulator', createSimulatorAdapter()],
]);

export function getChannelAdapter(channel) { return registry.get(channel) || null; }
export function listChannelAdapters() { return [...registry.values()]; }
export function isDispatchableChannel(channel) { return channel !== 'simulator' && Boolean(getChannelAdapter(channel)?.sendText); }
export function getChannelCatalog() {
  const state = loadState();
  const integrations = state.integrations || {};
  return listChannelAdapters().map((adapter) => {
    const integration = integrations[adapter.id] || {};
    const diagnostics = adapter.diagnostics?.() || null;
    const conversations = state.conversations.filter((item) => item.tenantId === config.tenantId && item.channel === adapter.id && item.status !== 'closed');
    return {
      id: adapter.id,
      label: adapter.label,
      kind: adapter.kind,
      status: adapter.status,
      // Kept as an alias for existing clients. It means automatic replies,
      // never whether inbound webhooks are accepted.
      enabled: integration.automationEnabled !== false,
      automationEnabled: integration.automationEnabled !== false,
      activeConversations: conversations.length,
      pendingConversations: conversations.filter((item) => item.status === 'pending' || item.humanState === 'pending').length,
      connectionStatus: diagnostics?.connectionStatus || 'not_configured',
      capabilities: adapter.capabilities,
      description: adapter.description || null,
      webhookPath: adapter.webhookPath || null,
      diagnostics,
    };
  });
}
