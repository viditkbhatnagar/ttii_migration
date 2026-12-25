import { z } from 'zod';

const booleanFromEnv = z.union([z.boolean(), z.string(), z.number()]).transform((value) => {
  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number') {
    return value !== 0;
  }

  const normalized = value.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
});

const optionalStringFromEnv = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }

  return value;
}, z.string().optional());

const optionalUrlFromEnv = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }

  return value;
}, z.string().url().optional());

// Render injects PORT; map it to API_PORT so the rest of the app reads one variable.
if (process.env.PORT && !process.env.API_PORT) {
  process.env.API_PORT = process.env.PORT;
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().default('0.0.0.0'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  APP_BASE_URL: z.string().url().default('http://localhost:4000'),
  DATABASE_URL: z.string().default('mongodb://localhost:27017/ttii_lms'),
  MYSQL_HOST: z.string().default('localhost'),
  MYSQL_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  MYSQL_DATABASE: z.string().default('ttii'),
  MYSQL_USER: z.string().default('ttii'),
  MYSQL_PASSWORD: z.string().default('ttii_dev_password'),
  AUTH_SESSION_TTL_SECONDS: z.coerce.number().int().min(60).default(3600),
  PASSWORD_RESET_TOKEN_KEY: z.string().min(16).default('ttii-dev-reset-token-key-change-me'),
  PASSWORD_RESET_TOKEN_TTL_SECONDS: z.coerce.number().int().min(300).default(1800),
  OTP_SIGNING_KEY: z.string().min(16).default('ttii-dev-otp-signing-key-change-me'),
  OTP_LENGTH: z.coerce.number().int().min(4).max(8).default(6),
  OTP_TTL_SECONDS: z.coerce.number().int().min(60).default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  AUTH_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(30).default(900),
  AUTH_LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(5),
  AUTH_PASSWORD_RESET_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(5),
  AUTH_OTP_REQUEST_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(5),
  AUTH_OTP_VERIFY_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),

  EMAIL_PROVIDER: z.enum(['console', 'noop', 'brevo', 'smtp', 'msgraph']).default('console'),
  EMAIL_FROM_ADDRESS: z.string().default('hello@teachersindia.in'),
  EMAIL_FROM_NAME: z.string().default("Teachers' Training Institute of India"),
  // Finance/accounts mailbox that receives the "Payment Approval Required"
  // notification when a counsellor records a manual payment (Naji 2026-07-04).
  // Defaults so prod works without an .env change; override to redirect.
  ACCOUNTS_EMAIL: z.string().default('accounts@teachersindia.in'),
  EMAIL_BREVO_API_KEY: optionalStringFromEnv,
  EMAIL_BREVO_BASE_URL: z.string().url().default('https://api.brevo.com/v3'),
  EMAIL_SMTP_HOST: optionalStringFromEnv,
  EMAIL_SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  EMAIL_SMTP_SECURE: z.coerce.boolean().default(false),
  EMAIL_SMTP_USERNAME: optionalStringFromEnv,
  EMAIL_SMTP_PASSWORD: optionalStringFromEnv,

  EMAIL_MSGRAPH_CLIENT_ID: optionalStringFromEnv,
  EMAIL_MSGRAPH_CLIENT_SECRET: optionalStringFromEnv,
  EMAIL_MSGRAPH_TENANT_ID: optionalStringFromEnv,
  EMAIL_MSGRAPH_SENDER_EMAIL: optionalStringFromEnv,

  // SSO (Sign in with Google / Microsoft) — student-only per Naji 2026-05-06.
  // When unset, the SSO routes refuse with 503 and the frontend hides the
  // buttons; this lets the code ship before the IdP apps are registered.
  GOOGLE_OAUTH_CLIENT_ID: optionalStringFromEnv,
  AZURE_AD_TENANT_ID: z.string().default('common'),
  AZURE_AD_CLIENT_ID: optionalStringFromEnv,
  AZURE_AD_CLIENT_SECRET: optionalStringFromEnv,
  AZURE_AD_REDIRECT_URI: optionalStringFromEnv,
  SSO_STATE_SIGNING_KEY: z.string().min(16).default('ttii-dev-sso-state-signing-key'),

  OTP_PROVIDER: z.enum(['console', 'noop', 'http']).default('console'),
  OTP_HTTP_ENDPOINT: optionalUrlFromEnv,
  OTP_HTTP_AUTH_TOKEN: optionalStringFromEnv,
  OTP_HTTP_SENDER_ID: optionalStringFromEnv,
  OTP_HTTP_TIMEOUT_MS: z.coerce.number().int().min(100).default(5000),

  // Object storage. 's3' = any S3-compatible store; TTII production uses
  // DigitalOcean Spaces (Spaces speaks the S3 API — this is NOT Amazon AWS).
  // Production: bucket ttii-lms-recordings in sgp1. Set S3_ENDPOINT to
  // https://<region>.digitaloceanspaces.com and S3_REGION to the Space's
  // datacenter slug (e.g. sgp1). See docs/digitalocean-spaces-setup.md.
  // TTII's credential artwork (Illustrator PDFs) and the General Sans font files. Kept on the
  // server, OUTSIDE git: the repo is public, and the font licence forbids redistributing them.
  CREDENTIAL_ASSETS_DIR: z.string().default('/opt/ttii-credential-assets'),
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_ROOT: z.string().default('/tmp/ttii-storage'),
  STORAGE_LOCAL_SIGNING_KEY: z.string().min(16).default('ttii-dev-storage-signing-key'),
  S3_BUCKET: optionalStringFromEnv,
  // SigV4 signing region. For DigitalOcean Spaces this must equal the Space's
  // datacenter slug (sgp1/blr1/nyc3/...), not an AWS region.
  S3_REGION: z.string().default('ap-south-1'),
  S3_ACCESS_KEY_ID: optionalStringFromEnv,
  S3_SECRET_ACCESS_KEY: optionalStringFromEnv,
  S3_ENDPOINT: optionalUrlFromEnv,
  S3_FORCE_PATH_STYLE: booleanFromEnv.default(true),
  S3_PUBLIC_BASE_URL: optionalUrlFromEnv,
  // Test site only (deploy/staging): its database is a copy of live, so its file keys point at the
  // live bucket. true = file deletes are skipped (and logged) so the test site can never remove a
  // file that live still uses. Leave unset in production.
  STORAGE_DELETES_DISABLED: booleanFromEnv.default(false),

  PAYMENT_PROVIDER: z.enum(['mock', 'razorpay']).default('mock'),
  PAYMENT_RAZORPAY_KEY_ID: optionalStringFromEnv,
  PAYMENT_RAZORPAY_KEY_SECRET: optionalStringFromEnv,
  PAYMENT_RAZORPAY_WEBHOOK_SECRET: optionalStringFromEnv,
  PAYMENT_RAZORPAY_BASE_URL: z.string().url().default('https://api.razorpay.com/v1'),

  ZOOM_PROVIDER: z.enum(['zoom_sdk', 'noop']).default('zoom_sdk'),
  ZOOM_SDK_KEY: z.string().default('ttii-dev-zoom-sdk-key'),
  ZOOM_SDK_SECRET: z.string().min(16).default('ttii-dev-zoom-sdk-secret-change-me'),
  ZOOM_SIGNATURE_TTL_SECONDS: z.coerce.number().int().min(60).default(7200),
  // Push notifications to the mobile apps through Firebase Cloud Messaging
  // (Firebase project "TTII App", id ttii-app). Firebase only delivers them;
  // the device tokens live in users.notification_token. Stays 'noop' (the
  // admin send form refuses with 503) until the project's service-account key
  // is on the server, OUTSIDE git (this repo is public), e.g.
  // /opt/ttii-secrets/ttii-app-fcm-service-account.json, chmod 600.
  PUSH_PROVIDER: z.enum(['fcm', 'noop']).default('noop'),
  FCM_SERVICE_ACCOUNT_FILE: optionalStringFromEnv,

  OPENAI_PROVIDER: z.enum(['mock', 'openai']).default('mock'),
  OPENAI_API_KEY: optionalStringFromEnv,
  OPENAI_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  OPENAI_DEFAULT_MODEL: z.string().default('gpt-4o-mini'),
  OPENAI_TIMEOUT_MS: z.coerce.number().int().min(100).default(15000),
  OPENAI_RETRY_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(6).default(3),
  OPENAI_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(25).default(250),

  // Ainvox cloud-telephony (admin click-to-call + recorded call history).
  // Outbound calls are placed from the browser Dialer SDK; call logs and
  // recordings are pulled server-side via Basic Auth (public:secret) — the
  // secret key NEVER reaches the browser. Defaults to 'noop' so the routes
  // refuse with 503 until the keys are generated from the Ainvox dashboard.
  AINVOX_PROVIDER: z.enum(['ainvox', 'noop']).default('noop'),
  AINVOX_BASE_URL: z.string().url().default('https://app.ainvox.com'),
  AINVOX_PUBLIC_KEY: optionalStringFromEnv,
  AINVOX_SECRET_KEY: optionalStringFromEnv,
  // Required by the call-log API (verified live — the endpoint 400s without it).
  AINVOX_ACCOUNT_ID: optionalStringFromEnv,
  AINVOX_VIRTUAL_NUMBER: optionalStringFromEnv,
  AINVOX_TIMEOUT_MS: z.coerce.number().int().min(100).default(15000),
  // Server-side click-to-call: Ainvox fetches call-control JSON from a PUBLIC
  // flow endpoint on our API (it can't send our auth token), so it's guarded by
  // this unguessable token instead. AINVOX_PUBLIC_BASE_URL must be a host Ainvox
  // can reach (NOT APP_BASE_URL — that points at a dead host in prod).
  AINVOX_FLOW_TOKEN: optionalStringFromEnv,
  AINVOX_PUBLIC_BASE_URL: z.string().url().default('https://admin.teachersindia.in'),
  // Click-to-call callback: the agent leg rings the logged-in admin's profile
  // phone; this is the global fallback when an admin has no phone on file.
  AINVOX_DEFAULT_AGENT_PHONE: optionalStringFromEnv,
  // Browser dialer (talk in the dashboard, no login): our server logs in with
  // these account credentials to mint short-lived tokens that pre-authenticate
  // the embedded widget. Never sent to the browser except as the minted tokens.
  AINVOX_LOGIN_EMAIL: optionalStringFromEnv,
  AINVOX_LOGIN_PASSWORD: optionalStringFromEnv,
  // Public origin of THIS API (scheme + host, no path), used for links the
  // mobile app opens in a web view (e.g. the lesson quiz page). Unset in
  // production, where it falls back to AINVOX_PUBLIC_BASE_URL
  // (https://admin.teachersindia.in); the test site sets its own host.
  PUBLIC_API_URL: optionalUrlFromEnv,
});

export const env = envSchema.parse(process.env);
