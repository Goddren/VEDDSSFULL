#!/bin/bash
set -e
cd /opt/vedd
git checkout -- .
git pull origin main
systemctl restart vedd-web
sleep 8
echo "service: $(systemctl is-active vedd-web)"
echo "HEAD: $(git rev-parse --short HEAD)"
curl -s https://veddbuild.xyz/api/health | head -c 200; echo
curl -s https://veddbuild.xyz/sw.js | grep -m1 CACHE_VERSION
