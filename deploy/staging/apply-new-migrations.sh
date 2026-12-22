#!/usr/bin/env bash
# Apply the deploy/migrations/*.sql files that are new on `staging` (not yet on `main`) to the TEST
# database, so a schema change is tried here before anyone runs it on live. The files say
# `USE lms_ttii;`; the database name is rewritten to lms_ttii_staging. Each file runs once per copy
# (refresh-db.sh starts a fresh copy, then calls this again). Live is never touched.
set -euo pipefail

APP_DIR=/opt/ttii-lms-staging
DB=lms_ttii_staging
cd "$APP_DIR"
sql() { mariadb -N -B "$@"; }   # local test server, root over the unix socket

sql -e "CREATE TABLE IF NOT EXISTS \`$DB\`._staging_migrations (
  file VARCHAR(255) NOT NULL PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)"

git fetch -q origin main
new_files=$(git diff --name-only --diff-filter=A origin/main...HEAD -- deploy/migrations/ | grep '\.sql$' | sort || true)
if [ -z "$new_files" ]; then echo "    no new SQL migrations on staging"; exit 0; fi

while read -r f; do
  name=$(basename "$f")
  [ "$(sql -e "SELECT COUNT(*) FROM \`$DB\`._staging_migrations WHERE file = '${name//\'/}'")" = 0 ] || continue
  echo "    applying $name"
  sed -E "s/\\blms_ttii\\b/$DB/g" "$f" | sql "$DB"
  sql -e "INSERT INTO \`$DB\`._staging_migrations (file) VALUES ('${name//\'/}')"
done <<< "$new_files"
