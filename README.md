# The Trail LTD: website

## Vercel deployment

1. Push this project to GitHub.
2. Import the repository in Vercel.
3. Keep the Framework Preset set to **Other**. `vercel.json` publishes `public/` and `api/inquiries.js` handles inquiry submissions.
4. Configure these environment variables for inquiry email delivery:
   - `RESEND_API_KEY`
   - `INQUIRY_TO_EMAIL`
   - `INQUIRY_FROM_EMAIL`
5. Add the custom domain in Vercel and update DNS with the records Vercel provides.

For local development, run `npm start` and open `http://127.0.0.1:3000`. Local inquiries are stored securely in `data/inquiries.ndjson` until email delivery is configured.

A polished, responsive multi-page travel agency website for The Trail LTD (Nairobi, Kenya), with destination and trip discovery, inquiry forms, a teal visual identity, and time-aware animated landscape effects.

No Docker. It needs only Node.js.

## Quick start (on your own computer)

1. Install Node.js 18 or newer from https://nodejs.org (the LTS version is fine).
2. Open a terminal in this folder and run:

   ```
   npm install
   cp .env.example .env
   npm start
   ```

3. Open http://127.0.0.1:3000 in your browser.

On Windows use `copy .env.example .env` instead of `cp`.

## Keep it private until launch

Open `.env` and set a password:

```
SITE_PASSWORD=choose-a-long-password-here
```

Now the whole site, including the form, asks for a username (`trail`) and that password. Search engines are blocked and AI crawlers are always blocked. When you are ready to go public, delete the password line, set `INDEXABLE=true` if you want Google to list the site, and restart.

## What you must fill in before launch

Search the `public` folder for text in `[square brackets]` and replace it:

- `public/privacy.html`: replace `[address]` and have a Kenyan advocate review the policy.
- Official logo files supplied by The Trail are in `public/img/the-trail-logo-horizontal.png` and `public/img/the-trail-logo-icon.png`.
- The website contact details are maintained in `public/contact.html` and the page footers.

## Seeing the applications people send

Applications are saved in `data/applications.ndjson` on the server (one record per line). This folder is outside the public web folder and is never served.

To open them in Excel or Google Sheets:

```
npm run export > applications.csv
```

Treat that file as confidential. It holds people's personal details. Delete old applications you no longer need, as your privacy policy promises.

## Settings (`.env`)

| Setting | What it does |
| --- | --- |
| `SITE_PASSWORD` | Turns on private mode (password for the whole site). Empty means public. |
| `SITE_USER` | The username for private mode. Default `trail`. |
| `INDEXABLE` | `true` lets search engines list the site. AI crawlers stay blocked either way. |
| `SITE_ORIGIN` | Your site address, e.g. `https://thetrail.co.ke`. Locks the form to your own site. |
| `ALLOWED_HOSTS` | Comma-separated domain names the server answers to. Blocks access by raw IP. |
| `TRUST_PROXY` | Set to `1` when nginx sits in front of the app. |
| `NODE_ENV` | Set to `production` on the live server. |
| `HOST`, `PORT` | Where the app listens. Keep `127.0.0.1` behind nginx. |

## What is in this folder

```
public/            Everything visitors can see (the only folder the server shares)
  index.html       The home page and application form
  privacy.html     Privacy policy (draft)
  styles.css       Brand styling (forest green, clay, sand)
  app.js           Menu and form behaviour
  robots.txt       Asks AI crawlers to stay away
  img/             Logo and favicon
server.js          The hardened web server
scripts/           Helper to export applications to CSV
deploy/            nginx and systemd examples for a live server
.env.example       Settings template (copy to .env)
README.md          This file
SECURITY.md        What is protected, and the honest limits
DEPLOY.md          Step-by-step: putting it on a server
```

## Changing the look

Colours and fonts are at the top of `public/styles.css` (the `:root` block). The site uses system fonts on purpose: nothing loads from other companies' servers, which is better for privacy, speed and security.

The sky tint and sun position follow the visitor's device-local clock; they do not use geolocation or astronomical sunrise data. Animations respect the device's reduced-motion preference.

## Updating dependencies

Run `npm audit --omit=dev` every month, and `npm update` when it reports problems. Then restart the app.
