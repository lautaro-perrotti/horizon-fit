const clients = new Set();
const HEARTBEAT_MS = 25_000;

export function subscribeRealtime(res) {
  clients.add(res);
  res.write('event: ready\ndata: {"ok":true}\n\n');
  const heartbeat = setInterval(() => {
    try { res.write(': keep-alive\n\n'); } catch { clearInterval(heartbeat); clients.delete(res); }
  }, HEARTBEAT_MS);
  return () => { clearInterval(heartbeat); clients.delete(res); };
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
