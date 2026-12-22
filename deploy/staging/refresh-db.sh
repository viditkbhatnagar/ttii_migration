#!/usr/bin/env bash
# Copy the LIVE TTII database into the TEST database, then mask personal data.
#  - Live is only read: one mariadb-dump --single-transaction with the live API's user.
#  - Login sessions, password-reset tokens and the auth audit log are not copied (empty tables).
#  - The test API stays stopped until masking has passed its checks.
#   /opt/ttii-lms-staging/deploy/staging/refresh-db.sh
# Then run set-test-logins.sh (the copy has no usable passwords).
set -euo pipefail

APP_DIR=/opt/ttii-lms-staging
LIVE_ENV=/opt/ttii-lms/.env
DB=lms_ttii_staging
APP=ttii-api-staging
MASK_SQL="$APP_DIR/deploy/staging/mask-pii.sql"
BCRYPTJS="$APP_DIR/node_modules/bcryptjs"
NO_DATA_TABLES=(auth_session auth_audit_log password_reset_token ci_sessions)

cd "$APP_DIR"
grep -q "^MYSQL_DATABASE=$DB\$" .env || { echo "Refusing: $APP_DIR/.env must use $DB" >&2; exit 1; }
[ -f "$MASK_SQL" ] || { echo "Missing $MASK_SQL" >&2; exit 1; }
[ -d "$BCRYPTJS" ] || { echo "Run deploy-staging.sh first (needs node_modules)" >&2; exit 1; }

eval "$(python3 - "$LIVE_ENV" <<'PY'
import shlex, sys, urllib.parse
env = {}
for line in open(sys.argv[1]):
    line = line.strip()
    if not line or line.startswith('#') or '=' not in line:
        continue
    k, v = line.split('=', 1)
    v = v.strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in '"\'':
        v = v[1:-1]
    env[k] = v
u = urllib.parse.urlparse(env['DATABASE_URL'])
for key, val in (("LIVE_HOST", u.hostname or ""), ("LIVE_PORT", str(u.port or 3306)),
                 ("LIVE_USER", urllib.parse.unquote(u.username or "")),
                 ("LIVE_PASS", urllib.parse.unquote(u.password or "")),
                 ("LIVE_DB", u.path.lstrip("/"))):
    print(f"{key}={shlex.quote(val)}")
PY
)"
[ "$LIVE_DB" = "lms_ttii" ] || { echo "Refusing: unexpected live DB '$LIVE_DB'" >&2; exit 1; }
[ "$LIVE_DB" != "$DB" ] || exit 1

sql() { mariadb "$@"; }   # local test server, root over the unix socket
live_dump() { MYSQL_PWD="$LIVE_PASS" mariadb-dump -h"$LIVE_HOST" -P"$LIVE_PORT" -u"$LIVE_USER" \
  --single-transaction --quick --skip-lock-tables --no-tablespaces \
  --skip-triggers --skip-routines --skip-events --hex-blob "$@"; }

if pm2 describe "$APP" >/dev/null 2>&1; then pm2 stop "$APP" >/dev/null; fi
trap 'echo "!! Refresh failed - the test API stays stopped (no unmasked data is served)." >&2' ERR

echo "==> [1/5] Recreate an empty $DB"
sql -e "DROP DATABASE IF EXISTS \`$DB\`;
  CREATE DATABASE \`$DB\` CHARACTER SET utf8mb3 COLLATE utf8mb3_general_ci;
  GRANT ALL PRIVILEGES ON \`$DB\`.* TO 'ttii_staging'@'127.0.0.1';"

echo "==> [2/5] Copy live $LIVE_DB -> $DB (read-only on live)"
IGNORE=()
for t in "${NO_DATA_TABLES[@]}"; do IGNORE+=("--ignore-table=$LIVE_DB.$t"); done
live_dump "${IGNORE[@]}" "$LIVE_DB" | sql "$DB"
live_dump --no-data "$LIVE_DB" "${NO_DATA_TABLES[@]}" | sql "$DB"
echo "    tables: $(sql -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB'")"

echo "==> [3/5] Mask personal data"
SALT=$(openssl rand -hex 16)
UNUSABLE_HASH=$(node -e "process.stdout.write(require('$BCRYPTJS').hashSync(require('crypto').randomBytes(32).toString('base64'), 10))")
{ printf "SET @mask_salt = '%s';\nSET @unusable_hash = '%s';\n" "$SALT" "$UNUSABLE_HASH"; cat "$MASK_SQL"; } | sql "$DB"

echo "==> [4/5] Check the masking"
leftover=$(sql -N "$DB" -e "SELECT
    (SELECT COUNT(*) FROM users WHERE COALESCE(email,'') <> '' AND email NOT LIKE '%@example.invalid')
  + (SELECT COUNT(*) FROM users WHERE COALESCE(user_email,'') <> '' AND user_email NOT LIKE '%@example.invalid')
  + (SELECT COUNT(*) FROM applications WHERE COALESCE(email,'') <> '' AND email NOT LIKE '%@example.invalid')
  + (SELECT COUNT(*) FROM applications WHERE name NOT LIKE 'Applicant %')
  + (SELECT COUNT(*) FROM centres WHERE COALESCE(email,'') <> '' AND email NOT LIKE '%@example.invalid')
  + (SELECT COUNT(*) FROM users WHERE notification_token IS NOT NULL OR otp IS NOT NULL)
  + (SELECT COUNT(*) FROM user_details WHERE COALESCE(aadhar_no,'') <> '' OR COALESCE(passport_no,'') <> '')
  + (SELECT COUNT(*) FROM applications WHERE COALESCE(aadhar_no,'') <> '' OR COALESCE(signature_data,'') <> '')
  + (SELECT COUNT(*) FROM application_form_tokens WHERE COALESCE(draft_data,'') NOT IN ('', '{}'))
  + (SELECT GREATEST(COUNT(DISTINCT password) - 1, 0) FROM users WHERE COALESCE(password,'') <> '')
  + (SELECT COUNT(*) FROM settings WHERE \`key\` IN ('razorpay_api_secret_key','smtp_pass','notification_key','zoom_secret_key','openai_api_key') AND value <> '')
  + (SELECT COUNT(*) FROM live_settings WHERE COALESCE(api_client_secret,'') <> '')
  + (SELECT COUNT(*) FROM auth_session) + (SELECT COUNT(*) FROM password_reset_token)")
if [ "$leftover" != "0" ]; then
  echo "!! Masking check failed ($leftover rows still look real) - test API stays stopped." >&2
  exit 1
fi
echo "    masking check passed"

echo "==> [5/5] Re-apply staging-only SQL migrations, then start the test API"
"$APP_DIR/deploy/staging/apply-new-migrations.sh"
trap - ERR
if pm2 describe "$APP" >/dev/null 2>&1; then pm2 start "$APP" >/dev/null; echo "    test API started"; fi
echo "==> Done. Now run: $APP_DIR/deploy/staging/set-test-logins.sh"
