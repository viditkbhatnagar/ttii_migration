#!/usr/bin/env bash
# Deploy the `staging` branch to the TTII LMS TEST site (same droplet as live, fully separate).
# Run by .github/workflows/deploy-staging.yml on every push to `staging`, or by hand:
#   /opt/ttii-lms-staging/deploy/staging/deploy-staging.sh
set -euo pipefail

APP_DIR=/opt/ttii-lms-staging
APP=ttii-api-staging
PORT=4100

cd "$APP_DIR"
[ "$(pwd -P)" = "$APP_DIR" ] || { echo "Refusing: not in $APP_DIR" >&2; exit 1; }
[ -f .env ] || { echo "Missing $APP_DIR/.env (see deploy/staging/README.md)" >&2; exit 1; }
# Guards: never point the test site at the live database, port or file deletes.
grep -q '^MYSQL_DATABASE=lms_ttii_staging$' .env || { echo "Refusing: .env must use lms_ttii_staging" >&2; exit 1; }
grep -q '^MYSQL_HOST=127.0.0.1$' .env || { echo "Refusing: the test database must be local" >&2; exit 1; }
grep -q "^API_PORT=$PORT\$" .env || { echo "Refusing: the test API must use port $PORT" >&2; exit 1; }
grep -q '^STORAGE_DELETES_DISABLED=true$' .env || { echo "Refusing: STORAGE_DELETES_DISABLED must be true" >&2; exit 1; }

# The droplet has 2 GB RAM: never build at the same time as a live deploy.
for i in $(seq 1 60); do
  pgrep -f '/opt/ttii-lms/node_modules/.bin/(tsc|vite)|/opt/ttii-lms/node_modules/(typescript|vite)/' >/dev/null || break
  [ "$i" = 1 ] && echo "==> waiting for the live build to finish..."
  sleep 10
done

echo "==> [1/6] Sync to origin/staging"
git fetch -q origin
git reset -q --hard origin/staging
git log -1 --oneline

echo "==> [2/6] Install dependencies"
nice -n 10 npm ci --no-audit --no-fund

echo "==> [3/6] Build (low priority, so live stays responsive)"
# The API typecheck needs ~1.3 GB of heap (Prisma types); same limit as the live deploy.
NODE_OPTIONS=--max-old-space-size=1800 nice -n 10 npm run build
find apps/web/dist/assets -type f -mtime +7 -delete 2>/dev/null || true

echo "==> [4/6] SQL migrations that are new on staging -> test database"
deploy/staging/apply-new-migrations.sh

echo "==> [5/6] (Re)start the test API"
mkdir -p /var/log/ttii-lms-staging
if pm2 describe "$APP" >/dev/null 2>&1; then
  pm2 restart "$APP" --update-env
else
  pm2 start deploy/staging/ecosystem.staging.config.cjs
fi
pm2 save

echo "==> [6/6] Health"
for i in $(seq 1 30); do
  code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/health" || echo 000)
  if [ "$code" = 200 ]; then echo "    test API healthy (attempt $i)"; exit 0; fi
  sleep 2
done
echo "ERROR: the test API did not answer 200 on /api/health" >&2
exit 1
