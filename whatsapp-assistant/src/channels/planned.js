export function createPlannedAdapter({ id, label, kind, capabilities = [], description }) {
  const unavailable = async () => { throw new Error(`${label} todavía no está habilitado en esta fase`); };
  return {
    id,
    label,
    kind,
    status: 'planned',
    capabilities,
    description,
    webhookPath: null,
    verifyWebhook: unavailable,
    receiveWebhook: unavailable,
    sendText: unavailable,
    sendTemplate: unavailable,
    diagnostics: () => ({ mode: id, connectionStatus: 'planned', aiProvider: null, aiConfigured: false }),
    testConnection: unavailable,
  };
}
