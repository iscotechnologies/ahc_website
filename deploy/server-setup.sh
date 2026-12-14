#!/usr/bin/env bash
# One-time root setup on the JB server. Run as root from the repo checkout (deploy/ dir contents copied over).
# Idempotent. Does NOT touch other sites, DNS or certificates.
set -euo pipefail
cd "$(dirname "$0")"
ss -ltn | grep -q ':3300 ' && { echo "port 3300 busy"; exit 1; }
install -d -o jbdeploy -g jbdeploy /var/www/ahc /var/www/ahc/website /var/www/ahc/website/releases /var/www/ahc/website/shared
install -d -o root -g root /var/www/ahc/acme
tar czf /root/nginx-backup-$(date +%Y%m%d%H%M%S).tgz /etc/nginx
install -m 644 nginx/ayusya-website-locations.conf /etc/nginx/snippets/ayusya-website-locations.conf
install -m 644 nginx/ayusya-website.http.conf /etc/nginx/sites-available/ayusyahealthcare.com
ln -sfn /etc/nginx/sites-available/ayusyahealthcare.com /etc/nginx/sites-enabled/ayusyahealthcare.com
nginx -t
systemctl reload nginx
echo "OK: nginx stage-1 (HTTP) enabled for ayusyahealthcare.com + www"
