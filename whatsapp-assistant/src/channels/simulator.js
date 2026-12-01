import { config } from '../config.js';
import { loadState, mutate, helpers } from '../store.js';
import { ingestInboundMessage } from '../core/conversations.js';

export function createSimulatorAdapter() {
  return {
    id: 'simulator',
    label: 'Simulador local',
    kind: 'development',
    status: 'active',
    capabilities: ['text', 'playground', 'human_handoff'],
    webhookPath: null,
    receiveWebhook: async () => ({ ok: false, status: 404, error: 'simulator_uses_api' }),
    sendText: async ({ messageId }) => mutate((state) => {
      const message = state.messages.find((item) => item.id === messageId);
      if (message) message.status = 'simulated';
      const outbox = state.outbox.find((item) => item.messageId === messageId);
      if (outbox) outbox.status = 'simulated';
      return { simulated: true, messageId };
    }),
    ingest: ({ waId, name, text, messageId }) => ingestInboundMessage({ tenantId: config.tenantId, channel: 'simulator', externalUserId: waId, name, text, messageId }),
    diagnostics: () => ({ mode: 'simulator', connectionStatus: 'local', aiProvider: config.aiProvider, aiConfigured: config.aiProvider === 'mock' || Boolean(config.openaiApiKey) }),
    testConnection: async () => ({ ok: true, status: 'local' }),
  };
}
