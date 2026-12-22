#!/usr/bin/env bash
# One-time setup of the TTII LMS TEST site on the LMS droplet (ttii-nodejs-lms). Re-runnable:
# it skips what already exists and never touches the live app, its .env or the live database.
#   git clone -b staging https://github.com/viditkbhatnagar/ttii_migration.git /opt/ttii-lms-staging
#   /opt/ttii-lms-staging/deploy/staging/setup-server.sh
# Then: deploy-staging.sh -> refresh-db.sh -> set-test-logins.sh (see README.md).
set -euo pipefail

APP_DIR=/opt/ttii-lms-staging
LIVE_ENV=/opt/ttii-lms/.env
DB=lms_ttii_staging
DB_USER=ttii_staging
HERE="$APP_DIR/deploy/staging"

[ "$(id -u)" = 0 ] || { echo "Run as root" >&2; exit 1; }
[ -d "$APP_DIR/.git" ] || { echo "Clone the repo to $APP_DIR first (branch staging)" >&2; exit 1; }
[ -f "$LIVE_ENV" ] || { echo "Missing $LIVE_ENV" >&2; exit 1; }

echo "==> [1/4] MariaDB for the test copy (listens on 127.0.0.1 only)"
if ! dpkg -s mariadb-server >/dev/null 2>&1; then
  apt-get update -q
  # needrestart: list only, never restart other services (live nginx / API) during the install.
  DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l NEEDRESTART_SUSPEND=1 apt-get install -y -q mariadb-server
fi
install -m 644 "$HERE/mariadb/60-ttii-staging.cnf" /etc/mysql/mariadb.conf.d/60-ttii-staging.cnf
systemctl restart mariadb
systemctl is-active --quiet mariadb
ss -ltn | grep -q '127.0.0.1:3306' || { echo "MariaDB is not on 127.0.0.1:3306" >&2; exit 1; }
if ss -ltn | grep -qE '(0\.0\.0\.0|\*|\[::\]):3306'; then echo "MariaDB listens publicly - stop" >&2; exit 1; fi

echo "==> [2/4] Test database, its user and the test .env"
if [ -f "$APP_DIR/.env" ]; then
  echo "    $APP_DIR/.env exists - left as is"
else
  umask 077
  DB_PASS=$(openssl rand -hex 24)
  mariadb -e "CREATE DATABASE IF NOT EXISTS \`$DB\` CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci;
    CREATE USER IF NOT EXISTS '$DB_USER'@'127.0.0.1' IDENTIFIED BY '$DB_PASS';
    ALTER USER '$DB_USER'@'127.0.0.1' IDENTIFIED BY '$DB_PASS';
    GRANT ALL PRIVILEGES ON \`$DB\`.* TO '$DB_USER'@'127.0.0.1';"
  DB_PASS="$DB_PASS" python3 - "$LIVE_ENV" "$APP_DIR/.env" <<'PY'
import os, secrets, sys
live = {}
for line in open(sys.argv[1]):
    line = line.strip()
    if not line or line.startswith('#') or '=' not in line:
        continue
    k, v = line.split('=', 1)
    live[k] = v.strip()
# Copied from live: plain settings and the file bucket (deletes are switched off below).
keep = ['NODE_ENV', 'API_HOST', 'APP_BASE_URL', 'VITE_API_BASE_URL', 'VITE_BASE_DOMAIN',
        'AUTH_SESSION_TTL_SECONDS', 'PASSWORD_RESET_TOKEN_TTL_SECONDS', 'OTP_LENGTH', 'OTP_TTL_SECONDS',
        'OTP_MAX_ATTEMPTS', 'AUTH_RATE_LIMIT_WINDOW_SECONDS', 'AUTH_LOGIN_RATE_LIMIT_MAX',
        'AUTH_PASSWORD_RESET_RATE_LIMIT_MAX', 'AUTH_OTP_REQUEST_RATE_LIMIT_MAX', 'AUTH_OTP_VERIFY_RATE_LIMIT_MAX',
        'EMAIL_FROM_ADDRESS', 'STORAGE_PROVIDER', 'S3_BUCKET', 'S3_REGION', 'S3_ACCESS_KEY_ID',
        'S3_SECRET_ACCESS_KEY', 'S3_ENDPOINT', 'S3_FORCE_PATH_STYLE', 'S3_PUBLIC_BASE_URL',
        'CREDENTIAL_ASSETS_DIR']
pw = os.environ['DB_PASS']
rnd = lambda: secrets.token_hex(32)
test = {
    'API_PORT': '4100',
    'MYSQL_HOST': '127.0.0.1', 'MYSQL_PORT': '3306', 'MYSQL_DATABASE': 'lms_ttii_staging',
    'MYSQL_USER': 'ttii_staging', 'MYSQL_PASSWORD': pw,
    'DATABASE_URL': f'mysql://ttii_staging:{pw}@127.0.0.1:3306/lms_ttii_staging',
    'VITE_PORTAL_HOST_PREFIX': 'test-',
    # New secrets: nothing signed on live is valid here, and the other way round.
    'PASSWORD_RESET_TOKEN_KEY': rnd(), 'OTP_SIGNING_KEY': rnd(),
    'STORAGE_LOCAL_SIGNING_KEY': rnd(), 'SSO_STATE_SIGNING_KEY': rnd(),
    'STORAGE_LOCAL_ROOT': '/opt/ttii-lms-staging-storage',
    'STORAGE_DELETES_DISABLED': 'true',
    # No real email, SMS, payments, Zoom, calls, AI or push from the test site.
    'EMAIL_PROVIDER': 'console', 'EMAIL_FROM_NAME': '"TTII TEST SITE"', 'OTP_PROVIDER': 'console',
    'PAYMENT_PROVIDER': 'mock', 'ZOOM_PROVIDER': 'noop', 'OPENAI_PROVIDER': 'mock',
    'AINVOX_PROVIDER': 'noop', 'PUSH_PROVIDER': 'noop',
}
lines = ['# TTII LMS TEST site settings (deploy/staging/setup-server.sh). Not live. chmod 600.']
lines += [f'{k}={live[k]}' for k in keep if k in live]
lines += [f'{k}={v}' for k, v in test.items()]
with open(sys.argv[2], 'w') as f:
    f.write('\n'.join(lines) + '\n')
os.chmod(sys.argv[2], 0o600)
PY
  echo "    wrote $APP_DIR/.env (600): $(grep -oE '^[A-Z_0-9]+=' "$APP_DIR/.env" | tr -d '=' | tr '\n' ' ')"
fi
mkdir -p /var/log/ttii-lms-staging /opt/ttii-lms-staging-storage

echo "==> [3/4] nginx site for the test hosts (HTTP until certbot adds HTTPS)"
if [ ! -e /etc/nginx/sites-enabled/ttii-lms-staging ]; then
  install -m 644 "$HERE/nginx/test.teachersindia.conf" /etc/nginx/sites-available/ttii-lms-staging
  ln -s /etc/nginx/sites-available/ttii-lms-staging /etc/nginx/sites-enabled/ttii-lms-staging
  if nginx -t 2>/dev/null; then
    systemctl reload nginx
  else
    rm -f /etc/nginx/sites-enabled/ttii-lms-staging
    nginx -t
    exit 1
  fi
else
  echo "    already enabled - left as is"
fi

echo "==> [4/4] Next"
echo "    $HERE/deploy-staging.sh     # build + start the test API (port 4100)"
echo "    $HERE/refresh-db.sh         # masked copy of live"
echo "    $HERE/set-test-logins.sh    # one login per role -> /root/ttii-lms-staging-test-logins.txt"
echo "    after DNS: certbot --nginx -d test-admin.teachersindia.in -d test-learn.teachersindia.in -d test-admissions.teachersindia.in"
