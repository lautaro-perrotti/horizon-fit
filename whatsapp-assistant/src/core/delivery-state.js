const rank = { queued: 0, pending_send: 0, sending: 0, retry_pending: 0, sent: 1, delivered: 2, read: 3 };

export function acceptsDeliveryStatus(current, incoming) {
  if (current === 'read' && incoming !== 'read') return false;
  if (current === 'delivered' && incoming !== 'read' && incoming !== 'delivered') return false;
  if (current === 'failed' && incoming === 'sent') return false;
  if (incoming === 'failed' && ['delivered', 'read'].includes(current)) return false;
  if (rank[current] != null && rank[incoming] != null) return rank[incoming] >= rank[current];
  return true;
}
