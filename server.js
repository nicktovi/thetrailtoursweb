'use strict';

/*
 * The Trail LTD website server.
 * Serves ONLY the files in ./public and one form endpoint (POST /api/apply).
 * Everything here is deliberately small so there is little to attack.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---- Minimal .env loader (no extra dependency). Real environment variables win. ----
(function loadEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
})();

const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const {
  createHandler,
  createMemoryStore,
  createUpstashStore
} = require('./lib/trail-presence');

// ---- Configuration ----
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const PRODUCTION = process.env.NODE_ENV === 'production';
const SITE_PASSWORD = process.env.SITE_PASSWORD || '';        // set = private mode
const SITE_USER = process.env.SITE_USER || 'trail';
const INDEXABLE = process.env.INDEXABLE === 'true';           // allow search engines (never AI)
const SITE_ORIGIN = (process.env.SITE_ORIGIN || '').replace(/\/+$/, ''); // https://yourdomain
const ALLOWED_HOSTS = (process.env.ALLOWED_HOSTS || '')
  .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const TRUST_PROXY = Number(process.env.TRUST_PROXY) || 0;     // 1 when behind nginx

const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'applications.ndjson');

const THEMES = new Set(['builders', 'thinkers', 'reset', 'any']);

// AI training and AI assistant crawlers. Matched against the User-Agent header.
const AI_AGENTS = [
  'GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'Claude-Web', 'Claude-User',
  'Claude-SearchBot', 'anthropic-ai', 'Google-Extended', 'Applebot-Extended', 'PerplexityBot',
  'Perplexity-User', 'CCBot', 'Bytespider', 'Amazonbot', 'FacebookBot', 'meta-externalagent',
  'meta-externalfetcher', 'cohere-ai', 'cohere-training-data-crawler', 'Diffbot', 'DuckAssistBot',
  'MistralAI-User', 'Ai2Bot', 'ImagesiftBot', 'Omgilibot', 'Omgili', 'YouBot', 'Timpibot',
  'PetalBot', 'Scrapy', 'img2dataset', 'Webzio', 'Kangaroo Bot', 'PanguBot', 'SemrushBot-OCOB'
];
const AI_REGEX = new RegExp(AI_AGENTS.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');

const app = express();
app.disable('x-powered-by');
app.disable('etag');
if (TRUST_PROXY > 0) app.set('trust proxy', TRUST_PROXY);

const hasPresenceStore = process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN;
const presenceStore = hasPresenceStore
  ? createUpstashStore({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN
  })
  : (PRODUCTION ? null : createMemoryStore());
const trailPresenceHandler = createHandler({
  store: presenceStore,
  mode: hasPresenceStore ? 'Upstash Redis' : 'local memory'
});

// ---- Security headers ----
const cspDirectives = {
  defaultSrc: ["'none'"],
  scriptSrc: ["'self'"],
  styleSrc: ["'self'"],
  imgSrc: ["'self'", 'data:'],
  fontSrc: ["'self'"],
  connectSrc: ["'self'"],
  manifestSrc: ["'self'"],
  formAction: ["'self'"],
  frameAncestors: ["'none'"],
  baseUri: ["'none'"],
  objectSrc: ["'none'"]
};
if (PRODUCTION) cspDirectives.upgradeInsecureRequests = [];

app.use(helmet({
  contentSecurityPolicy: { useDefaults: false, directives: cspDirectives },
  referrerPolicy: { policy: 'no-referrer' },
  strictTransportSecurity: { maxAge: 63072000, includeSubDomains: true },
  crossOriginResourcePolicy: { policy: 'same-origin' },
  crossOriginOpenerPolicy: { policy: 'same-origin' }
}));

app.use((req, res, next) => {
  res.setHeader('Permissions-Policy',
    'camera=(), microphone=(), geolocation=(self), accelerometer=(self), gyroscope=(self), magnetometer=(self), payment=(), usb=(), interest-cohort=()');
  res.setHeader('X-Robots-Tag', INDEXABLE
    ? 'noai, noimageai'
    : 'noindex, nofollow, noarchive, nosnippet, noai, noimageai');
  res.setHeader('Cache-Control', 'no-cache');
  next();
});

// ---- Only the expected methods ----
app.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'POST') return next();
  res.setHeader('Allow', 'GET, HEAD, POST');
  return res.status(405).type('text/plain').send('Method not allowed');
});

// ---- Only the expected hostnames (stops access by raw IP and host-header tricks) ----
app.use((req, res, next) => {
  if (ALLOWED_HOSTS.length === 0) return next();
  const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  if (ALLOWED_HOSTS.includes(host)) return next();
  return res.status(421).type('text/plain').send('Misdirected request');
});

// ---- Refuse AI crawlers and AI assistants outright ----
app.use((req, res, next) => {
  const ua = String(req.headers['user-agent'] || '');
  if (AI_REGEX.test(ua)) {
    return res.status(403).type('text/plain').send('Forbidden');
  }
  return next();
});

// ---- Private mode: password for the whole site until launch ----
function digest(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}
const EXPECTED_USER = digest(SITE_USER);
const EXPECTED_PASS = digest(SITE_PASSWORD);

app.use((req, res, next) => {
  if (!SITE_PASSWORD) return next();
  const header = req.headers.authorization || '';
  if (header.startsWith('Basic ')) {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const i = decoded.indexOf(':');
    if (i > -1) {
      const userOk = crypto.timingSafeEqual(digest(decoded.slice(0, i)), EXPECTED_USER);
      const passOk = crypto.timingSafeEqual(digest(decoded.slice(i + 1)), EXPECTED_PASS);
      if (userOk && passOk) return next();
    }
  }
  res.setHeader('WWW-Authenticate', 'Basic realm="The Trail (private preview)", charset="UTF-8"');
  return res.status(401).type('text/plain').send('Authentication required');
});

// ---- Rate limits ----
app.use(rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many requests'
}));

const applyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ error: 'Too many applications from this connection. Please try again later.' })
});

const trailPresenceLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many location requests. Please wait a moment.' }
});

app.post(
  '/api/trail-presence',
  trailPresenceLimiter,
  express.json({ limit: '2kb', strict: true }),
  trailPresenceHandler
);

// ---- Inquiry form: optional email delivery with local data fallback ----
app.post('/api/inquiries', applyLimiter, express.json({ limit: '10kb', strict: true }), async (req, res) => {
  const b = req.body || {};
  if (!sameOrigin(req)) return res.status(403).json({ error: 'Request not allowed.' });
  if (typeof b.website === 'string' && b.website.length) return res.json({ ok: true });
  const name = clean(b.name, 100, false);
  const email = clean(b.email, 150, false).toLowerCase();
  const phone = clean(b.phone, 25, false);
  const interest = clean(b.interest, 100, false);
  const message = clean(b.message, 2000, true);
  if (name.length < 2 || !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email) || message.length < 10) {
    return res.status(400).json({ error: 'Please check your name, email and message.' });
  }

  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.INQUIRY_TO_EMAIL;
  if (apiKey && to) {
    try {
      const sent = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: process.env.INQUIRY_FROM_EMAIL || 'The Trail <onboarding@resend.dev>',
          to: [to],
          reply_to: email,
          subject: `New The Trail inquiry: ${interest || 'General'}`,
          text: `Name: ${name}\nEmail: ${email}\nPhone: ${phone || 'Not provided'}\nInterest: ${interest || 'General'}\n\n${message}`
        })
      });
      if (!sent.ok) throw new Error(`Resend returned ${sent.status}`);
      return res.json({ ok: true });
    } catch (error) {
      return res.status(502).json({ error: 'We could not send your inquiry. Please try again.' });
    }
  }

  await fs.promises.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  await fs.promises.appendFile(
    path.join(DATA_DIR, 'inquiries.ndjson'),
    JSON.stringify({ id: crypto.randomUUID(), receivedAt: new Date().toISOString(), name, email, phone, interest, message }) + '\n',
    { mode: 0o600 }
  );
  return res.json({ ok: true });
});

// ---- Static files: only ./public is ever served ----
app.use(express.static(PUBLIC_DIR, {
  dotfiles: 'ignore',
  index: 'index.html',
  extensions: ['html'],
  redirect: false,
  setHeaders(res, filePath) {
    if (/\.(?:css|js)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    } else if (!/\.html?$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
  }
}));

// ---- Application form ----
function clean(value, max, allowNewlines) {
  if (typeof value !== 'string') return '';
  let s = value.normalize('NFC');
  // remove control characters (keep newlines only where allowed)
  s = allowNewlines
    ? s.replace(/[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F]/g, '')
    : s.replace(/[\u0000-\u001F\u007F]/g, ' ');
  return s.trim().slice(0, max);
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  if (SITE_ORIGIN) return origin === SITE_ORIGIN;
  try {
    return new URL(origin).host === req.headers.host;
  } catch (e) {
    return false;
  }
}

app.post('/api/apply', applyLimiter, express.json({ limit: '10kb', strict: true }), async (req, res, next) => {
  try {
    if (!sameOrigin(req)) return res.status(403).json({ error: 'Request not allowed.' });
    if (!req.is('application/json') || typeof req.body !== 'object' || req.body === null) {
      return res.status(400).json({ error: 'Invalid request.' });
    }

    const b = req.body;

    // Honeypot: real people never fill this in. Pretend success so bots learn nothing.
    if (typeof b.website === 'string' && b.website.length > 0) {
      return res.status(200).json({ ok: true });
    }

    const name = clean(b.name, 100, false);
    const email = clean(b.email, 150, false).toLowerCase();
    const phone = clean(b.phone, 25, false);
    const theme = clean(b.theme, 20, false);
    const about = clean(b.about, 1000, true);

    if (name.length < 2) return res.status(400).json({ error: 'Please enter your name.' });
    if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (phone && !/^[0-9+()\-\s]{7,25}$/.test(phone)) {
      return res.status(400).json({ error: 'Please enter a valid phone number or leave it empty.' });
    }
    if (!THEMES.has(theme)) return res.status(400).json({ error: 'Please choose a Trail.' });
    if (about.length < 10) return res.status(400).json({ error: 'Please tell us a little more about what you hope to get from the trip.' });
    if (b.consent !== true) return res.status(400).json({ error: 'Please agree so we can contact you.' });

    const record = {
      id: crypto.randomUUID(),
      receivedAt: new Date().toISOString(),
      name, email, phone, theme, about
    };

    await fs.promises.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
    await fs.promises.appendFile(DATA_FILE, JSON.stringify(record) + '\n', { mode: 0o600 });

    return res.status(200).json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

// ---- Everything else ----
app.use((req, res) => {
  res.status(404).type('text/plain').send('Not found');
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  // Never leak stack traces or internals to visitors.
  const bad = err && (err.type === 'entity.parse.failed' || err.type === 'entity.too.large');
  const status = bad ? (err.type === 'entity.too.large' ? 413 : 400) : 500;
  if (status === 500) console.error('Server error:', err && err.message);
  if (req.path.startsWith('/api/')) {
    return res.status(status).json({ error: status === 500 ? 'Something went wrong.' : 'Invalid request.' });
  }
  return res.status(status).type('text/plain').send(status === 500 ? 'Server error' : 'Bad request');
});

const server = app.listen(PORT, HOST, () => {
  console.log(`The Trail is running on http://${HOST}:${PORT}`);
  console.log(SITE_PASSWORD ? 'Private mode: ON (password required)' : 'Private mode: OFF (site is public)');
  console.log(INDEXABLE ? 'Search engines: allowed' : 'Search engines: blocked');
});

server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.keepAliveTimeout = 5000;

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
