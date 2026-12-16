import { config } from '../config.js';
import { getMetaStatus, sendWhatsAppTemplate, sendWhatsAppText, sendWhatsAppTypingIndicator, testMetaConnection } from '../meta.js';

export function createWhatsAppCloudAdapter() {
  return {
    id: 'whatsapp',
    label: 'WhatsApp Cloud API',
    kind: 'official_api',
    status: 'active',
    capabilities: ['text', 'templates', 'webhooks', 'delivery_statuses', 'typing_indicator', 'human_handoff'],
    webhookPath: '/webhooks/whatsapp',
    async verifyWebhook(url) {
      const { verifyMetaChallenge } = await import('../whatsapp.js');
      return verifyMetaChallenge(Object.fromEntries(url.searchParams));
    },
    async receiveWebhook({ raw, payload, signature }) {
      const { verifyMetaSignature, processMetaWebhookPayload } = await import('../whatsapp.js');
      if (!verifyMetaSignature(raw, signature)) return { ok: false, status: 401, error: 'invalid_signature' };
      return { ok: true, ...processMetaWebhookPayload(payload) };
    },
    sendText: sendWhatsAppText,
    sendTypingIndicator: sendWhatsAppTypingIndicator,
    sendTemplate: sendWhatsAppTemplate,
    diagnostics: getMetaStatus,
    testConnection: testMetaConnection,
    config: { phoneNumberId: config.meta.phoneNumberId, businessAccountId: config.meta.businessAccountId, graphApiVersion: config.meta.graphApiVersion },
  };
}
