import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMessagingEvents, sendMetaText } from '../src/channels/meta-messaging.js';
import { isDispatchableChannel } from '../src/channels/index.js';

test('normalizes Meta text, attachment and postback events while rejecting another account and echoes', () => {
  const events = normalizeMessagingEvents({
    object: 'page',
    entry: [{
      id: 'page-1',
      messaging: [
        { sender: { id: 'psid-1' }, recipient: { id: 'page-1' }, timestamp: 1, message: { mid: 'm-1', text: 'Hola' } },
        { sender: { id: 'psid-1' }, recipient: { id: 'page-1' }, timestamp: 2, postback: { title: 'Ver productos', payload: 'products' } },
        { sender: { id: 'psid-1' }, recipient: { id: 'page-1' }, timestamp: 3, message: { mid: 'm-3', attachments: [{ type: 'image', payload: { url: 'https://example.test/image.jpg' } }] } },
        { sender: { id: 'page-1' }, recipient: { id: 'page-1' }, message: { mid: 'echo', text: 'echo', is_echo: true } },
        { sender: { id: 'psid-2' }, recipient: { id: 'other-page' }, message: { mid: 'wrong', text: 'wrong account' } },
      ],
    }],
  }, { channel: 'messenger', accountId: 'page-1' });

  assert.equal(events.length, 3);
  assert.deepEqual(events.map((event) => event.type), ['text', 'postback', 'attachment']);
  assert.equal(events[1].text, 'Ver productos');
  assert.equal(events[2].metadata.recipientId, 'page-1');
});

test('sends Messenger response messages with the provider response type', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url: String(url), options };
    return new Response(JSON.stringify({ message_id: 'mid-1' }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const result = await sendMetaText({ host: 'graph.facebook.com', version: 'v27.0', token: 'token', accountId: 'page-1', recipientId: 'psid-1', text: 'Hola', messagingType: 'RESPONSE' });
    assert.equal(result.message_id, 'mid-1');
    assert.match(request.url, /graph\.facebook\.com\/v27\.0\/page-1\/messages$/);
    assert.deepEqual(JSON.parse(request.options.body), { recipient: { id: 'psid-1' }, messaging_type: 'RESPONSE', message: { text: 'Hola' } });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('real Meta adapters remain dispatchable instead of being marked simulated', () => {
  assert.equal(isDispatchableChannel('instagram'), true);
  assert.equal(isDispatchableChannel('messenger'), true);
  assert.equal(isDispatchableChannel('whatsapp'), true);
  assert.equal(isDispatchableChannel('simulator'), false);
});
