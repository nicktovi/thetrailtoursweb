'use strict';

const crypto = require('node:crypto');

const ACTIVE_WINDOW_MS = 90_000;
const UPDATE_INTERVAL_SECONDS = 8;
const MAX_DISTANCE_METERS = 5_000;
const MAX_NEARBY_USERS = 20;
const GEO_KEY = 'thetrail:presence:v1:geo';
const SEEN_KEY = 'thetrail:presence:v1:seen';
const SESSION_PREFIX = 'thetrail:presence:v1:session:';
const UPDATE_PREFIX = 'thetrail:presence:v1:update:';

function distanceBetween(lat1, lon1, lat2, lon2) {
  const radians = value => value * Math.PI / 180;
  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function bearingBetween(lat1, lon1, lat2, lon2) {
  const radians = value => value * Math.PI / 180;
  const y = Math.sin(radians(lon2 - lon1)) * Math.cos(radians(lat2));
  const x = Math.cos(radians(lat1)) * Math.sin(radians(lat2))
    - Math.sin(radians(lat1)) * Math.cos(radians(lat2)) * Math.cos(radians(lon2 - lon1));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

function publicPeer(id, distance, bearing) {
  return {
    id: id.slice(0, 8),
    distanceMeters: Math.max(250, Math.round(distance / 250) * 250),
    bearingDegrees: (Math.round(bearing / 45) * 45) % 360
  };
}

function createMemoryStore(now = Date.now) {
  const sessions = new Map();

  function removeExpired() {
    const cutoff = now() - ACTIVE_WINDOW_MS;
    for (const [id, session] of sessions) {
      if (session.updatedAt < cutoff) sessions.delete(id);
    }
  }

  return {
    async start(id, location) {
      removeExpired();
      sessions.set(id, { ...location, updatedAt: now(), lastRequestAt: now() });
    },
    async isActive(id) {
      removeExpired();
      return sessions.has(id);
    },
    async update(id, location) {
      removeExpired();
      const session = sessions.get(id);
      if (!session) return 'inactive';
      if (now() - session.lastRequestAt < UPDATE_INTERVAL_SECONDS * 1000) return 'rate-limited';
      Object.assign(session, location, { updatedAt: now(), lastRequestAt: now() });
      return 'updated';
    },
    async nearby(id, latitude, longitude) {
      removeExpired();
      return [...sessions.entries()]
        .filter(([otherId]) => otherId !== id)
        .map(([otherId, session]) => ({
          id: otherId,
          distance: distanceBetween(latitude, longitude, session.latitude, session.longitude),
          bearing: bearingBetween(latitude, longitude, session.latitude, session.longitude)
        }))
        .filter(peer => peer.distance <= MAX_DISTANCE_METERS)
        .sort((a, b) => a.distance - b.distance)
        .slice(0, MAX_NEARBY_USERS)
        .map(peer => publicPeer(peer.id, peer.distance, peer.bearing));
    },
    async stop(id) {
      sessions.delete(id);
    }
  };
}

function createUpstashStore({ url, token, now = Date.now } = {}) {
  const baseUrl = String(url || '').replace(/\/+$/, '');
  const authToken = String(token || '');

  async function pipeline(commands) {
    if (!baseUrl || !authToken) throw new Error('Location storage is not configured.');
    const response = await fetch(`${baseUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(commands)
    });
    if (!response.ok) throw new Error('Location storage request failed.');
    const results = await response.json();
    if (!Array.isArray(results)) throw new Error('Location storage returned an invalid response.');
    const failed = results.find(item => item && item.error);
    if (failed) throw new Error('Location storage command failed.');
    return results.map(item => item.result);
  }

  async function command(...args) {
    const [result] = await pipeline([args]);
    return result;
  }

  async function removeExpired() {
    const stale = await command(
      'ZRANGEBYSCORE', SEEN_KEY, '-inf', String(now() - ACTIVE_WINDOW_MS), 'LIMIT', '0', '100'
    );
    if (!Array.isArray(stale) || stale.length === 0) return;
    const commands = [
      ['ZREM', GEO_KEY, ...stale],
      ['ZREM', SEEN_KEY, ...stale],
      ...stale.map(id => ['DEL', `${SESSION_PREFIX}${id}`, `${UPDATE_PREFIX}${id}`])
    ];
    await pipeline(commands);
  }

  async function writeLocation(id, location, refreshSession) {
    const timestamp = now();
    const commands = [
      ['GEOADD', GEO_KEY, location.longitude, location.latitude, id],
      ['ZADD', SEEN_KEY, timestamp, id]
    ];
    if (refreshSession) {
      commands.push(['SET', `${SESSION_PREFIX}${id}`, '1', 'EX', String(ACTIVE_WINDOW_MS / 1000)]);
      commands.push(['EXPIRE', GEO_KEY, '180']);
      commands.push(['EXPIRE', SEEN_KEY, '180']);
    }
    await pipeline(commands);
  }

  return {
    async start(id, location) {
      await writeLocation(id, location, true);
      await command('SET', `${UPDATE_PREFIX}${id}`, String(now()), 'EX', String(UPDATE_INTERVAL_SECONDS));
    },
    async isActive(id) {
      return (await command('GET', `${SESSION_PREFIX}${id}`)) === '1';
    },
    async update(id, location) {
      if (!await this.isActive(id)) return 'inactive';
      const accepted = await command(
        'SET', `${UPDATE_PREFIX}${id}`, String(now()), 'NX', 'EX', String(UPDATE_INTERVAL_SECONDS)
      );
      if (accepted !== 'OK') return 'rate-limited';
      await writeLocation(id, location, true);
      return 'updated';
    },
    async nearby(id, latitude, longitude) {
      await removeExpired();
      const rows = await command(
        'GEOSEARCH', GEO_KEY, 'FROMLONLAT', String(longitude), String(latitude),
        'BYRADIUS', '5', 'km', 'WITHDIST', 'WITHCOORD', 'COUNT', '51', 'ASC'
      );
      if (!Array.isArray(rows) || rows.length === 0) return [];

      const candidates = rows
        .filter(row => Array.isArray(row) && row.length >= 3 && String(row[0]) !== id)
        .slice(0, MAX_NEARBY_USERS * 2);
      if (!candidates.length) return [];
      const seen = await pipeline(candidates.map(row => ['ZSCORE', SEEN_KEY, String(row[0])]));
      const cutoff = now() - ACTIVE_WINDOW_MS;

      return candidates.flatMap((row, index) => {
        const lastSeen = Number(seen[index]);
        const coordinates = row[2];
        if (!Number.isFinite(lastSeen) || lastSeen < cutoff || !Array.isArray(coordinates)) return [];
        const otherLongitude = Number(coordinates[0]);
        const otherLatitude = Number(coordinates[1]);
        const distance = distanceBetween(latitude, longitude, otherLatitude, otherLongitude);
        if (!Number.isFinite(distance) || distance > MAX_DISTANCE_METERS) return [];
        return [publicPeer(
          String(row[0]),
          distance,
          bearingBetween(latitude, longitude, otherLatitude, otherLongitude)
        )];
      }).slice(0, MAX_NEARBY_USERS);
    },
    async stop(id) {
      await pipeline([
        ['DEL', `${SESSION_PREFIX}${id}`, `${UPDATE_PREFIX}${id}`],
        ['ZREM', SEEN_KEY, id],
        ['ZREM', GEO_KEY, id]
      ]);
    }
  };
}

function validLocation(body) {
  return body
    && typeof body.latitude === 'number'
    && Number.isFinite(body.latitude)
    && body.latitude >= -90
    && body.latitude <= 90
    && typeof body.longitude === 'number'
    && Number.isFinite(body.longitude)
    && body.longitude >= -180
    && body.longitude <= 180;
}

function sameOrigin(request) {
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (!origin || !host) return false;

  try {
    const parsedOrigin = new URL(origin);
    const configuredOrigin = process.env.SITE_ORIGIN;
    if (configuredOrigin) return parsedOrigin.origin === configuredOrigin.replace(/\/+$/, '');
    return parsedOrigin.host.toLowerCase() === String(host).toLowerCase();
  } catch {
    return false;
  }
}

function createHandler({ store, mode = 'live', now = Date.now } = {}) {
  return async function handlePresence(request, response) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Vary', 'Origin');

    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return response.status(405).json({ error: 'Method not allowed.' });
    }
    if (!sameOrigin(request)) return response.status(403).json({ error: 'Request not allowed.' });
    if (!String(request.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
      return response.status(415).json({ error: 'Send a JSON request.' });
    }
    if (!store) {
      return response.status(503).json({ error: 'Live location sharing is not configured yet.' });
    }

    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return response.status(400).json({ error: 'Invalid location request.' });
    }

    const action = body.action;
    if (action !== 'start' && action !== 'update' && action !== 'stop') {
      return response.status(400).json({ error: 'Unknown location action.' });
    }
    if (action !== 'stop' && !validLocation(body)) {
      return response.status(400).json({ error: 'A valid GPS location is required.' });
    }
    if (action === 'start' && body.consent !== true) {
      return response.status(400).json({ error: 'Location sharing consent is required.' });
    }

    let token = '';
    if (action !== 'start') {
      const authorization = String(request.headers.authorization || '');
      const match = /^Bearer ([a-f0-9]{64})$/i.exec(authorization);
      if (!match) return response.status(401).json({ error: 'Location sharing session expired. Start sharing again.' });
      token = match[1].toLowerCase();
    }

    try {
      if (action === 'stop') {
        await store.stop(crypto.createHash('sha256').update(token).digest('hex'));
        return response.status(200).json({ ok: true });
      }

      if (action === 'start') {
        token = crypto.randomBytes(32).toString('hex');
        const id = crypto.createHash('sha256').update(token).digest('hex');
        await store.start(id, { latitude: body.latitude, longitude: body.longitude });
        const peers = await store.nearby(id, body.latitude, body.longitude);
        return response.status(200).json({ ok: true, token, peers, storage: mode });
      }

      const id = crypto.createHash('sha256').update(token).digest('hex');
      const updated = await store.update(id, { latitude: body.latitude, longitude: body.longitude });
      if (updated === 'inactive') {
        return response.status(401).json({ error: 'Location sharing session expired. Start sharing again.' });
      }
      if (updated === 'rate-limited') {
        return response.status(429).json({ error: 'Location updates are arriving too quickly.' });
      }
      const peers = await store.nearby(id, body.latitude, body.longitude);
      return response.status(200).json({ ok: true, peers });
    } catch (error) {
      console.error('Trail location service failed:', error.name || 'Error');
      return response.status(503).json({ error: 'Nearby location service is temporarily unavailable.' });
    }
  };
}

module.exports = {
  ACTIVE_WINDOW_MS,
  MAX_DISTANCE_METERS,
  bearingBetween,
  createHandler,
  createMemoryStore,
  createUpstashStore,
  distanceBetween
};
