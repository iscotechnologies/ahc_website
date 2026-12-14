# Ayusya Health Care website: self-hosted on the JB server (Nginx + PM2)

Replaces Vercel. Vite SPA built in GitHub Actions, rsynced to `163.128.112.43`, served by Nginx from
`/var/www/ahc/website/current/dist`. `/blog/:slug` is proxied to a tiny Node service (`ahc-website-og`, PM2,
`127.0.0.1:3300`) that injects OG meta from Supabase into `index.html` (replaces `api/og.js` + the Vercel rewrite).
Domain `ayusyahealthcare.com` + `www` is at **Bluehost DNS (not Cloudflare)**, so the origin terminates real TLS
(Let's Encrypt). Canonical host: `https://www.ayusyahealthcare.com`; apex redirects to www.

> **Workflow file:** our token lacks the `workflow` scope. Paste `deploy/github-workflow-deploy-prod.yml` on GitHub web as
> `.github/workflows/deploy-prod.yml` (Add file -> Create new file).

## Layout on the server
```
/var/www/ahc/website/            (jbdeploy)
  releases/<UTC-ts>-<sha>/       dist/  og/server.mjs  ecosystem.config.cjs
  current -> releases/<newest>   atomic swap; nginx root = current/dist; PM2 cwd
  shared/.env                    VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY (mode 600; written by the workflow each deploy)
/var/www/ahc/acme/               certbot webroot (root-owned)
```
PM2 app `ahc-website-og` on `127.0.0.1:3300` (3100 resume, 3200 blogs, 3001/8000-8082 are taken). Nginx files:
`/etc/nginx/snippets/ayusya-website-locations.conf` (shared) and `/etc/nginx/sites-available/ayusyahealthcare.com`.

## 1. GitHub: Settings -> Secrets and variables -> Actions
Secrets: `SSH_HOST` (163.128.112.43), `SSH_PORT` (2244), `SSH_USER` (jbdeploy), `SSH_KEY` (private key for this repo),
`DEPLOY_PATH` (/var/www/ahc/website), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_CLOUDINARY_CLOUD_NAME`,
`VITE_CLOUDINARY_UPLOAD_PRESET`, `VITE_EMAILJS_SERVICE_ID`, `VITE_EMAILJS_TEMPLATE_ID`, `VITE_EMAILJS_PUBLIC_KEY`.
Optional variable: `AHC_OG_PORT` (default 3300; must match ecosystem + nginx).

Deploy key: generate a dedicated one, `ssh-keygen -t ed25519 -f ahc_deploy -N '' -C ahc-website-deploy`, append the `.pub` to
`/home/jbdeploy/.ssh/authorized_keys` on the server, put the private half in `SSH_KEY`, delete the local copy.

## 2. One-time server setup (root)
```bash
git clone https://github.com/iscotechnologies/ahc_website.git /root/ahc_website && cd /root/ahc_website/deploy
./server-setup.sh        # dirs, nginx backup, snippet + HTTP-only site, nginx -t, reload
```
Then run the first deploy (Actions -> Deploy Production -> Run workflow). `pm2 save` is done by the workflow.

## 3. Pre-DNS verification (HTTP, against the IP)
```bash
H=www.ayusyahealthcare.com; IP=163.128.112.43
curl -s -o /dev/null -w '%{http_code}\n' --resolve $H:80:$IP http://$H/
curl -s --resolve $H:80:$IP http://$H/blog/<real-slug> | grep -E 'og:(title|image|url)'
curl -s -o /dev/null -w '%{http_code}\n' --resolve $H:80:$IP http://$H/services     # any SPA route
curl -sI --resolve $H:80:$IP http://$H/ | grep -i cache-control                      # no-cache
```
On the server: `sudo -u jbdeploy pm2 status`, `curl -s http://127.0.0.1:3300/healthz`.

## 4. HTTPS (only AFTER DNS points to 163.128.112.43)
Bluehost DNS: `A @ 163.128.112.43` and `A www 163.128.112.43` (or CNAME www -> apex); remove any Vercel records. Then as root:
```bash
dig +short ayusyahealthcare.com www.ayusyahealthcare.com        # both must print 163.128.112.43
certbot certonly --webroot -w /var/www/ahc/acme -d ayusyahealthcare.com -d www.ayusyahealthcare.com \
  --agree-tos -m <ops-email> --no-eff-email
cp /root/ahc_website/deploy/nginx/ayusya-website.tls.conf /etc/nginx/sites-available/ayusyahealthcare.com
nginx -t && systemctl reload nginx
curl -sI https://www.ayusyahealthcare.com/ ; curl -sI http://ayusyahealthcare.com/    # 200 ; 301 -> https://www.
certbot renew --dry-run                                                           # certbot.timer renews automatically
```
Webroot renewals work because both server blocks keep `/.well-known/acme-challenge/` open on :80. Rolling back to stage 1:
copy `ayusya-website.http.conf` back and reload. (If `/etc/letsencrypt/options-ssl-nginx.conf` is missing, install
`python3-certbot-nginx` or drop those two `include/ssl_dhparam` lines.)

## 5. Rollback
Automatic: after the swap the workflow polls `http://127.0.0.1:3300/healthz` (20 x 3 s); on failure it restores the previous
release and fails the job. Manual:
```bash
sudo -u jbdeploy bash -c 'cd /var/www/ahc/website && ls -1t releases && ln -sfn "$PWD/releases/<PREV>" current.tmp && mv -Tf current.tmp current &&
  cd current && pm2 startOrReload ecosystem.config.cjs --update-env'
```
Newest 5 releases kept (live + previous never pruned). Stop only this app: `pm2 stop ahc-website-og` (blog pages then fall back to the plain SPA).

## Notes
- `VITE_*` values are inlined at build time; the OG service reads Supabase from `shared/.env` (synced from the same secrets).
- The old `api/og.js` had the Supabase anon key hardcoded as a fallback; it is removed from the code but remains in git history (anon key is public by design; rotate if desired).
- Behaviour kept from og.js: OG pages send `X-Robots-Tag: noindex` and `no-store`. Remove in `deploy/og/server.mjs` if blog pages should be indexable.
- `vercel.json` and `api/og.js` were deleted; do not merge to main while Vercel is still the live host.
