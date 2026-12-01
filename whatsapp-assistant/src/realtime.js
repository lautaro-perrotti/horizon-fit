const clients = new Set();

export function subscribeRealtime(res) {
  clients.add(res);
  res.write('event: ready\ndata: {"ok":true}\n\n');
  return () => clients.delete(res);
}

export function broadcastRealtime(event, payload = {}) {
  const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    try { res.write(frame); } catch { clients.delete(res); }
  }
}

export function closeRealtimeClient(res) {
  clients.delete(res);
}
