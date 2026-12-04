'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  ACTIVE_WINDOW_MS,
  createHandler,
  createMemoryStore,
  createUpstashStore
} = require('../lib/trail-presence');

function request(body, token, origin) {
  const headers = {
    host: 'trail.example',
    origin: origin || 'https://trail.example',
    'content-type': 'application/json'
  };
  if (token) headers.authorization = `Bearer ${token}`;
  return { method: 'POST', headers, body };
}

function response() {
  return {
    headers: {},
    statusCode: 200,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

test('nearby results contain only an approximate bearing and distance', async () => {
  let now = 1_000_000;
  const store = createMemoryStore(() => now);
  const first = 'a'.repeat(64);
  const second = 'b'.repeat(64);

  await store.start(first, { latitude: -1.2864, longitude: 36.8172 });
  await store.start(second, { latitude: -1.2864, longitude: 36.8272 });
  const peers = await store.nearby(first, -1.2864, 36.8172);

  assert.equal(peers.length, 1);
  assert.equal(peers[0].id, second.slice(0, 8));
  assert.ok(peers[0].distanceMeters >= 750 && peers[0].distanceMeters <= 1_250);
  assert.equal(peers[0].bearingDegrees, 90);
  assert.deepEqual(Object.keys(peers[0]).sort(), ['bearingDegrees', 'distanceMeters', 'id']);

  now += ACTIVE_WINDOW_MS + 1;
  assert.deepEqual(await store.nearby(first, -1.2864, 36.8172), []);
});

test('location sharing requires same-origin consent and an active session token', async () => {
  const store = createMemoryStore();
  const handler = createHandler({ store, mode: 'test' });

  const noConsent = response();
  await handler(request({
    action: 'start',
    latitude: 0,
    longitude: 0
  }), noConsent);
  assert.equal(noConsent.statusCode, 400);

  const badOrigin = response();
  await handler(request({
    action: 'start',
    latitude: 0,
    longitude: 0,
    consent: true
  }, null, 'https://other.example'), badOrigin);
  assert.equal(badOrigin.statusCode, 403);

  const noSession = response();
  await handler(request({
    action: 'update',
    latitude: 0,
    longitude: 0
  }), noSession);
  assert.equal(noSession.statusCode, 401);

  const started = response();
  await handler(request({
    action: 'start',
    latitude: 0,
    longitude: 0,
    consent: true
  }), started);
  assert.equal(started.statusCode, 200);
  assert.match(started.body.token, /^[a-f0-9]{64}$/);

  const stopped = response();
  await handler(request({ action: 'stop' }, started.body.token), stopped);
  assert.equal(stopped.statusCode, 200);
});

test('memory sessions are removed after the active window', async () => {
  let now = 5_000;
  const store = createMemoryStore(() => now);
  const id = 'c'.repeat(64);

  await store.start(id, { latitude: 0, longitude: 0 });
  assert.equal(await store.isActive(id), true);
  now += ACTIVE_WINDOW_MS + 1;
  assert.equal(await store.isActive(id), false);
});

test('Upstash GEOSEARCH results are reduced to approximate nearby data', async () => {
  const originalFetch = global.fetch;
  const now = 1_000_000;
  const peerId = 'peer-id-123456';

  global.fetch = async (url, options) => {
    assert.equal(url, 'https://redis.example/pipeline');
    const commands = JSON.parse(options.body);
    const results = commands.map(command => {
      if (command[0] === 'ZRANGEBYSCORE') return { result: [] };
      if (command[0] === 'GEOSEARCH') {
        return { result: [[peerId, '0.9', ['36.8272', '-1.2864']]] };
      }
      if (command[0] === 'ZSCORE') return { result: now };
      throw new Error(`Unexpected Redis command: ${command[0]}`);
    });
    return { ok: true, json: async () => results };
  };

  try {
    const store = createUpstashStore({
      url: 'https://redis.example',
      token: 'test-token',
      now: () => now
    });
    const peers = await store.nearby('self', -1.2864, 36.8172);

    assert.deepEqual(peers, [{
      id: peerId.slice(0, 8),
      distanceMeters: 1_000,
      bearingDegrees: 90
    }]);
  } finally {
    global.fetch = originalFetch;
  }
});
