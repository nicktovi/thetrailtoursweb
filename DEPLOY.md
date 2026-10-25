# Putting The Trail on a server (no Docker)

This guide uses a small Linux server (Ubuntu 22.04 or 24.04) from any provider, with nginx in front and a free HTTPS certificate. Budget about KES 800 to 2,500 a month for the server.

Replace `thetrail.example` with your real domain, and point the domain's A record at the server's IP address first.

## 1. Prepare the server

```
sudo apt update && sudo apt upgrade -y
sudo apt install -y nginx ufw curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

Turn on the firewall (allow SSH before enabling it):

```
sudo ufw allow OpenSSH
sudo ufw allow "Nginx Full"
sudo ufw enable
```

Use SSH keys and switch off password logins (`PasswordAuthentication no` in `/etc/ssh/sshd_config`).

## 2. Put the app on the server

```
sudo adduser --system --group --home /opt/the-trail trail
sudo mkdir -p /opt/the-trail
# copy the project files into /opt/the-trail (scp, rsync or unzip)
cd /opt/the-trail
sudo npm install --omit=dev
sudo cp .env.example .env
sudo mkdir -p data
sudo chown -R trail:trail /opt/the-trail
sudo chmod 600 .env
```

Edit `/opt/the-trail/.env`:

```
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
TRUST_PROXY=1
SITE_ORIGIN=https://thetrail.example
ALLOWED_HOSTS=thetrail.example,www.thetrail.example
SITE_PASSWORD=a-long-password-while-you-are-still-testing
INDEXABLE=false
```

## 3. Run it as a service

```
sudo cp deploy/the-trail.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now the-trail
sudo systemctl status the-trail
```

## 4. nginx and HTTPS

```
sudo cp deploy/nginx.conf /etc/nginx/sites-available/the-trail
sudo nano /etc/nginx/sites-available/the-trail      # replace thetrail.example
sudo ln -s /etc/nginx/sites-available/the-trail /etc/nginx/sites-enabled/
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d thetrail.example -d www.thetrail.example
sudo nginx -t && sudo systemctl reload nginx
```

If nginx complains about the certificate files before certbot has run, comment out the HTTPS server block, run certbot, then restore it.

## 5. Check it

- `https://thetrail.example` asks for your password (private mode).
- `curl -I https://thetrail.example` shows the security headers.
- `curl -A "GPTBot" -I https://thetrail.example` returns 403.
- Submit a test application and confirm a line appears in `/opt/the-trail/data/applications.ndjson`.

## 6. Go public

1. Fill in the `[brackets]` in `public/` (licence number, privacy policy details, logo).
2. Remove `SITE_PASSWORD` from `.env` (or leave it empty).
3. Set `INDEXABLE=true` if you want Google to list the site.
4. `sudo systemctl restart the-trail`

## Looking after it

- **Backups:** copy `/opt/the-trail/data/` somewhere safe and encrypted each week. It is the only data you cannot recreate.
- **Updates:** monthly, `sudo apt update && sudo apt upgrade`, then `cd /opt/the-trail && sudo -u trail npm audit --omit=dev`. Restart the service afterwards.
- **Logs:** `sudo journalctl -u the-trail -n 100`.
- **Extra protection:** put the domain behind Cloudflare (free plan) and switch on its bot and AI-crawler blocking. It absorbs floods of traffic that no single server can.

## Cheaper, simpler alternative

If you do not want to manage a server, the `public/` folder is a complete static site and can be hosted on Netlify, Cloudflare Pages or similar. You would lose the built-in form endpoint (use that provider's form feature or a form service instead) and set the security headers in the host's settings, copying them from `server.js`.
