# TTII LMS — test site (staging)

A separate copy of the LMS where every change is checked by the TTII team before it goes live.

| | Test site | Live site |
|---|---|---|
| Admin portal (admin, sub-admin, counsellor, instructor) | https://test-admin.teachersindia.in | https://admin.teachersindia.in |
| Student portal | https://test-learn.teachersindia.in | https://learn.teachersindia.in |
| Centre portal (centre, associate) | https://test-admissions.teachersindia.in | https://admissions.teachersindia.in |
| Branch | `staging` (auto-deploys, `.github/workflows/deploy-staging.yml`) | `main` (`deploy.yml`) |
| Code | `/opt/ttii-lms-staging` | `/opt/ttii-lms` |
| API | PM2 `ttii-api-staging`, 127.0.0.1:4100 | PM2 `ttii-api`, 127.0.0.1:4000 |
| Database | `lms_ttii_staging` on a local MariaDB (127.0.0.1) | `lms_ttii` on the old droplet (10.122.0.2) |
| Settings | `/opt/ttii-lms-staging/.env` | `/opt/ttii-lms/.env` |
| Logs | `/var/log/ttii-lms-staging/` | `/var/log/ttii-lms/` |
| nginx | `/etc/nginx/sites-available/ttii-lms-staging` | `/etc/nginx/sites-available/ttii-lms` |

Both run on the same droplet (`ttii-nodejs-lms`). The test API cannot reach the live database: its
`.env` points at the local test database, and `deploy-staging.sh` refuses to run otherwise.

The test `.env` also sets `PUBLIC_API_URL=https://test-admin.teachersindia.in`, so links the mobile
app opens in a web view (lesson quiz page) stay on the test site. Production leaves it unset and
falls back to `https://admin.teachersindia.in`.

## How changes flow

1. Build on a feature branch, merge it into `staging`, push.
2. GitHub Actions deploys `staging` to the test site (about 5–10 minutes; it waits if a live deploy
   is building, because the droplet has 2 GB RAM).
3. The team tests on the test site (logins below).
4. Once they give the OK, merge `staging` into `main` → live deploys as usual.

New SQL files in `deploy/migrations/` that are on `staging` but not yet on `main` are applied to the
test database automatically (`apply-new-migrations.sh`, `USE lms_ttii` rewritten to the test
database). Live migrations stay manual, as before.

## What is switched off on the test site

- Email and OTP SMS go to the test API log (`/var/log/ttii-lms-staging/api.out.log`), never to people.
- Payments use the mock gateway; Zoom, Ainvox calls, OpenAI, Google/Microsoft sign-in and push
  notifications are off.
- **Files:** the test site uses the live file bucket so the copied records can open their files, but
  `STORAGE_DELETES_DISABLED=true` makes every delete a logged no-op, so it can never remove a live
  file. Files uploaded on the test site land in the same bucket under new, unique names.

## Test data

`refresh-db.sh` copies the live database (one read-only `mariadb-dump`) into `lms_ttii_staging`,
then runs `mask-pii.sql`:

- names, emails, phones, addresses, parents' names, Aadhaar/passport, PAN/GST/bank details become
  fakes or blanks; birthdays keep only the year
- photos, signatures, ID scans, receipts, qualification certificates and student documents are unlinked
- every password becomes unusable; login sessions, reset tokens and the auth audit log are not copied
- remarks, notes, chat messages and event text become `[masked]`; meeting links/passwords/recordings cleared
- API keys and passwords in the `settings` table are blanked

The test API stays stopped until the masking checks pass. Refresh whenever the team wants newer data.

## Test logins

`set-test-logins.sh` gives one existing user per role a test email, a test phone and a fresh random
password: `test.admin`, `test.subadmin`, `test.counsellor`, `test.instructor`, `test.centre`,
`test.associate`, `test.student` (all `@example.invalid`, phones `90000000NN`). They are written to
`/root/ttii-lms-staging-test-logins.txt` (root only). **Never commit them.** Re-run after every refresh.

## One-time setup (already done on ttii-nodejs-lms)

```bash
git clone -b staging https://github.com/viditkbhatnagar/ttii_migration.git /opt/ttii-lms-staging
/opt/ttii-lms-staging/deploy/staging/setup-server.sh    # MariaDB (local), test DB + .env, nginx
/opt/ttii-lms-staging/deploy/staging/deploy-staging.sh  # build + start the test API
/opt/ttii-lms-staging/deploy/staging/refresh-db.sh      # masked copy of live
/opt/ttii-lms-staging/deploy/staging/set-test-logins.sh
# after the DNS A records exist (test-admin, test-learn, test-admissions -> 68.183.94.1):
certbot --nginx -d test-admin.teachersindia.in -d test-learn.teachersindia.in -d test-admissions.teachersindia.in
```
