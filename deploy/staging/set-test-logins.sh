#!/usr/bin/env bash
# Give one existing user per role a test email + fresh random password on the TEST site.
# Picks users that have data to look at (most enrolments / applicants / courses).
# Passwords go ONLY to a root-only file on the droplet - never into git or chat.
#   /opt/ttii-lms-staging/deploy/staging/set-test-logins.sh
set -euo pipefail

APP_DIR=/opt/ttii-lms-staging
DB=lms_ttii_staging
OUT=/root/ttii-lms-staging-test-logins.txt
BCRYPTJS="$APP_DIR/node_modules/bcryptjs"

cd "$APP_DIR"
grep -q "^MYSQL_DATABASE=$DB\$" .env || { echo "Refusing: $APP_DIR/.env must use $DB" >&2; exit 1; }
sql() { mariadb -N -B "$DB" "$@"; }   # local test server, root over the unix socket
[ "$(mariadb -N -B -e 'SELECT DATABASE()' "$DB")" = "$DB" ] || exit 1

# label | role_id | portal | phone for the mobile app | how to pick the user
ROLES=(
  "admin|1|test-admin|9000000001|u.id * 0"
  "subadmin|8|test-admin|9000000008|u.id * 0"
  "counsellor|9|test-admin|9000000009|(SELECT COUNT(*) FROM applications a WHERE a.pipeline_user = u.id)"
  "instructor|3|test-admin|9000000003|(SELECT COUNT(*) FROM instructor_enrol i WHERE i.instructor_id = u.id AND i.deleted_at IS NULL)"
  "centre|7|test-admissions|9000000007|(COALESCE(u.centre_id, '') <> '')"
  "associate|10|test-admissions|9000000010|u.id * 0"
  "student|2|test-learn|9000000002|(SELECT COUNT(*) FROM enrol e WHERE e.user_id = u.id AND e.deleted_at IS NULL)"
)

umask 077
{
  echo "TTII LMS TEST site logins - created $(date -u '+%Y-%m-%d %H:%M UTC')"
  echo "Portals: https://test-admin.teachersindia.in  https://test-learn.teachersindia.in  https://test-admissions.teachersindia.in"
  echo "Data is a masked copy of live. Nothing here affects the live LMS. Sign in with the email (or phone) + password."
  echo
} > "$OUT.tmp"

for entry in "${ROLES[@]}"; do
  IFS='|' read -r label role portal phone score <<< "$entry"
  id=$(sql -e "SELECT u.id FROM users u WHERE u.role_id = $role AND u.deleted_at IS NULL
               ORDER BY (u.disabled_at IS NULL) DESC, (u.status = 1) DESC, $score DESC, u.id LIMIT 1")
  if [ -z "$id" ]; then echo "  (no $label user in the copy - skipped)"; continue; fi
  email="test.$label@example.invalid"
  password=$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | head -c 14)
  hash=$(printf '%s' "$password" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(require('$BCRYPTJS').hashSync(s,10)))")
  sql -e "UPDATE users SET email = '$email', user_email = '$email', phone = '$phone', country_code = '91',
            password = '$hash', name = CONCAT('Test ', '$label'), status = 1, disabled_at = NULL
          WHERE id = $id AND role_id = $role"
  printf '%-11s %-16s email: %-34s phone: %s  password: %s\n' "$label" "$portal" "$email" "$phone" "$password" >> "$OUT.tmp"
done
mv "$OUT.tmp" "$OUT"
chmod 600 "$OUT"
echo "Test logins written to $OUT (root only)."
