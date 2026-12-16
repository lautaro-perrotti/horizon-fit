import test from 'node:test';
import assert from 'node:assert/strict';
import { broadcastRealtime, subscribeRealtime } from '../src/realtime.js';

test('realtime subscribers receive complete state changes and stop after cleanup', () => {
  const frames = [];
  const response = { write: (frame) => { frames.push(frame); return true; } };
  const cleanup = subscribeRealtime(response);

  assert.match(frames[0], /^event: ready\n/);
  broadcastRealtime('state_changed', { at: '2026-12-04T00:00:00.000Z' });
  assert.match(frames[1], /^event: state_changed\ndata: \{"at":"2026-12-04T00:00:00\.000Z"\}\n\n$/);

  cleanup();
  broadcastRealtime('state_changed', { at: '2026-12-04T00:01:00.000Z' });
  assert.equal(frames.length, 2);
});
