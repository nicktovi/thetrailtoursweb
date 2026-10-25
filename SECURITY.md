# Security notes

## The honest summary

No website is "hackproof", and anyone who promises that is wrong. What this project does is remove most of the usual ways sites get broken into, keep what is left locked down, and block AI crawlers as firmly as a public website can. Read the "Limits" section so you know what it cannot do.

## What is protected

**Very little to attack.** The site is plain pages. There is no database, no admin login, no user accounts, no content management system and no plugins, which are where most website break-ins happen. The only moving part is one form endpoint.

**Only the public folder is shared.** The server can only hand out files inside `public/`. Source code, `.env`, `package.json` and the saved applications are never served. This was tested against direct and encoded path tricks.

**Browser security headers on every response:**

- A strict Content Security Policy: only scripts, styles and images from the site itself run. Injected or third-party scripts are blocked.
- HSTS (forces HTTPS), no framing (stops click-jacking), no MIME sniffing, no referrer sent to other sites, and camera, microphone and location switched off.
- Cross-origin isolation headers so other sites cannot embed or hotlink your files.

**A hardened form:**

- Accepts only same-site requests (origin check), only JSON, and only 10 KB.
- Every field is length-limited, cleaned of control characters and validated. Nothing is ever inserted into a page, so stored text cannot attack visitors.
- A hidden honeypot field catches simple bots, and the form allows 5 submissions per hour per connection.
- Records are saved with owner-only file permissions. The CSV export neutralises spreadsheet formula injection.
- Errors never reveal internals.

**Other protections:** request rate limiting, short timeouts against slow-connection attacks, only GET, HEAD and POST allowed, no `X-Powered-By` header, optional host allow-list, and a dependency check that currently reports no known vulnerabilities.

## Keeping the site private

Set `SITE_PASSWORD` in `.env`. The entire site then needs a password (compared in constant time). Use this on any server before launch. Combine it with HTTPS (see DEPLOY.md), because a password over plain HTTP can be read in transit.

## Blocking AI

The site blocks AI training crawlers and AI assistants in four layers:

1. `robots.txt` asks them to stay away (honest crawlers obey this).
2. The server returns "403 Forbidden" to known AI user-agents (GPTBot, ClaudeBot, PerplexityBot, CCBot, Bytespider, Google-Extended, Applebot-Extended and others, listed in `server.js`).
3. nginx does the same before the request reaches the app (see `deploy/nginx.conf`).
4. Every page and response says `noai, noimageai`, and search engines are blocked until you switch `INDEXABLE` on.

## Limits (please read)

- **A public website is public.** Anyone with a browser can read it. If a person copies text or takes screenshots, or pastes your page into an AI chat, no server can stop that. If content must stay secret, keep private mode on or do not put it on the site.
- **AI blocking is best-effort.** Blocking works on crawlers that identify themselves honestly. A scraper that pretends to be an ordinary browser cannot be reliably told apart from a person. Adding a CDN bot-protection service in front of the site (for example Cloudflare's bot and AI-crawler blocking) improves this further.
- **The server you run it on matters.** Keep the operating system updated, use SSH keys, and turn on the firewall (see DEPLOY.md). A secure app on a neglected server is not secure.
- **Applications are personal data.** Under Kenya's Data Protection Act, 2019, keep them protected, delete them when no longer needed, and register with the Data Protection Commissioner if required.
- **Rate limiting is per connection.** A large distributed attack needs a CDN or hosting-level protection, not just this app.

## Routine

- Monthly: `npm audit --omit=dev`, update, restart.
- Quarterly: change the private-mode password, review who has server access.
- After any incident or suspicious activity: change the password, check `data/` and the server logs, and tell affected people as the law requires.
