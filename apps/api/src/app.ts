import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';

import { AuthService } from './auth/auth-service.js';
import { getPrismaClient } from './data/prisma-client.js';
import { env } from './env.js';
import { createIntegrationRegistry } from './integrations/registry.js';
import type { IntegrationRegistry } from './integrations/contracts.js';
import { createPushProvider, type PushProvider } from './integrations/push-provider.js';
import { registerCronJobs } from './jobs/register-cron.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerContentRoutes } from './routes/content.js';
import { registerAssessmentRoutes } from './routes/assessment.js';
import { registerCommerceRoutes } from './routes/commerce.js';
import { registerEngagementRoutes } from './routes/engagement.js';
import { registerOperationsRoutes } from './routes/operations.js';
import { registerInstructorRoutes } from './routes/instructor.js';
import { registerCertificationRoutes } from './routes/certification.js';
import { registerProfileRoutes } from './routes/profile.js';
import { registerTelephonyRoutes } from './routes/telephony.js';
import { registerAppNotificationRoutes } from './routes/app-notifications.js';
import { registerAppQuizRoutes } from './routes/app-quiz.js';
import { registerAiFeatureRoutes } from './routes/ai-features.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Prisma returns BigInt for columns like `live_class.recording_size_bytes`, and
// Fastify's JSON serializer (JSON.stringify) throws "Do not know how to
// serialize a BigInt" the moment such a value reaches a response — which 500'd
// the cohort-detail page for any cohort whose live session had a recording size.
// Serialize BigInt as a Number app-wide; our only BigInt column is a byte count,
// comfortably within Number.MAX_SAFE_INTEGER (~9 PB).
(BigInt.prototype as unknown as { toJSON(): number }).toJSON = function (this: bigint): number {
  return Number(this);
};

export interface BuildAppOptions {
  integrations?: IntegrationRegistry;
  authService?: AuthService;
  push?: PushProvider;
}

export function buildApp(options: BuildAppOptions = {}) {
  const integrations = options.integrations ?? createIntegrationRegistry();
  const authService = options.authService ?? new AuthService({ integrations });
  const push =
    options.push ??
    createPushProvider({ provider: env.PUSH_PROVIDER, serviceAccountFile: env.FCM_SERVICE_ACCOUNT_FILE });

  const app = Fastify({
    logger: {
      level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
    },
    // PHP CodeIgniter (the legacy LMS) was case-insensitive for controller
    // names, so the Flutter app sends URLs like `/api/Course/get_subjects`,
    // `/api/Profile/index`, `/api/Home/index`. Fastify's default is
    // case-sensitive, which 404s every CamelCase URL on the new API.
    // Switch to case-insensitive so the same registered lowercase route
    // (`/course/get_subjects`) matches every casing the app may send.
    //
    // (Top-level `caseSensitive` works in Fastify 5 but emits FSTDEP022; the
    // forward-compatible spelling for Fastify 6 is `routerOptions.caseSensitive`.)
    routerOptions: {
      caseSensitive: false,
    },
  });

  app.register(cors, {
    origin: true,
    credentials: true,
  });

  app.register(helmet, {
    global: true,
    contentSecurityPolicy: false,
  });

  app.register(multipart, {
    // Course documents (e.g. multi-chapter PDFs) can be large — Risha hit a hard
    // wall on a 62.6 MB PDF at the old 50 MB cap. 200 MB matches the nginx
    // client_max_body_size in deploy/nginx-ttii.conf.template (both must agree;
    // nginx 413s first with an HTML page → the client saw "Unexpected token '<'").
    limits: { fileSize: 200 * 1024 * 1024 }, // 200MB
  });

  // --- API routes ---

  app.register(registerHealthRoutes, {
    prefix: '/api',
  });

  app.register(registerAuthRoutes, {
    prefix: '/api',
    authService,
  });

  app.register(registerContentRoutes, {
    prefix: '/api',
    authService,
    storage: integrations.storage,
  });

  app.register(registerAssessmentRoutes, {
    prefix: '/api',
    authService,
    storage: integrations.storage,
  });

  app.register(registerCommerceRoutes, {
    prefix: '/api',
    authService,
    integrations: {
      payment: integrations.payment,
    },
  });

  app.register(registerEngagementRoutes, {
    prefix: '/api',
    authService,
    storage: integrations.storage,
  });

  app.register(registerProfileRoutes, {
    prefix: '/api',
    authService,
    storage: integrations.storage,
  });

  app.register(registerInstructorRoutes, {
    prefix: '/api',
    authService,
    storage: integrations.storage,
  });

  app.register(registerCertificationRoutes, {
    prefix: '/api',
    authService,
  });

  app.register(registerOperationsRoutes, {
    prefix: '/api',
    authService,
    storage: integrations.storage,
  });

  // Ainvox telephony — admin-only call history + recordings (outbound calls
  // are placed from the browser Dialer SDK; this surfaces the logs/recordings).
  app.register(registerTelephonyRoutes, {
    prefix: '/api',
    authService,
  });

  // Admin → mobile app push notifications (admin Notifications page).
  app.register(registerAppNotificationRoutes, {
    prefix: '/api',
    authService,
    push,
  });

  // Mobile app: lesson quiz page opened in the app's web view (signed link).
  app.register(registerAppQuizRoutes, {
    prefix: '/api',
  });

  // Mobile app: LearnMate AI chat.
  app.register(registerAiFeatureRoutes, {
    prefix: '/api',
    authService,
    openai: integrations.openai,
  });

  // --- Background cron jobs ---
  registerCronJobs(app, {
    prisma: getPrismaClient(),
    storage: integrations.storage,
    email: integrations.email,
    teamsCreds: {
      clientId: env.EMAIL_MSGRAPH_CLIENT_ID,
      clientSecret: env.EMAIL_MSGRAPH_CLIENT_SECRET,
      tenantId: env.EMAIL_MSGRAPH_TENANT_ID,
    },
  });

  // --- Static file serving (production) ---
  // Serves the built Vite frontend from apps/web/dist/
  const webDistPath = path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(webDistPath)) {
    app.register(fastifyStatic, {
      root: webDistPath,
      wildcard: false,
    });

    // SPA fallback: any non-API route that doesn't match a static file → index.html
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api')) {
        return reply.status(404).send({ status: 0, message: 'Not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}
