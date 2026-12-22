import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { AuthService } from '../auth/auth-service.js';
import { requireLegacyAuth, requireLegacyRoles } from '../auth/middleware.js';
import { ADMIN_PORTAL_ROLES } from '../auth/roles.js';
import { AppNotificationError, AppNotificationService } from '../engagement/app-notification-service.js';
import type { PushProvider } from '../integrations/push-provider.js';

interface RegisterAppNotificationRoutesOptions {
  authService?: AuthService;
  push: PushProvider;
  appNotificationService?: AppNotificationService;
  [key: string]: unknown;
}

function requestUserId(request: FastifyRequest): string {
  const id = request.authContext?.user.id;
  return id !== undefined && id !== null ? String(id) : '';
}

function sendError(reply: FastifyReply, error: unknown): void {
  if (error instanceof AppNotificationError) {
    reply.code(error.statusCode).send({ status: 0, message: error.message, data: {} });
    return;
  }
  reply.log.error({ err: error }, 'app notification failed');
  reply.code(500).send({ status: 0, message: 'Could not send the notification.', data: {} });
}

/**
 * Admin → mobile app notifications (the admin "Notifications" page).
 *
 *   GET  /admin/notification/push_status   is push set up, and how many phones can receive it
 *   POST /admin/notification/send          { title, message, audience: 'all' | 'phone', phone? }
 */
export function registerAppNotificationRoutes(app: FastifyInstance, options: RegisterAppNotificationRoutesOptions): void {
  const authService = options.authService ?? new AuthService();
  const service = options.appNotificationService ?? new AppNotificationService(options.push);
  const requireAuth = requireLegacyAuth(authService);
  const requireAdminRole = requireLegacyRoles(authService, ADMIN_PORTAL_ROLES);

  app.get('/admin/notification/push_status', { preHandler: [requireAuth, requireAdminRole] }, async (_request, reply) => {
    try {
      reply.code(200).send({ status: 1, message: 'success', data: await service.status() });
    } catch (error: unknown) {
      sendError(reply, error);
    }
  });

  app.post('/admin/notification/send', { preHandler: [requireAuth, requireAdminRole] }, async (request, reply) => {
    try {
      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
      const result = await service.send(requestUserId(request), {
        title: typeof body.title === 'string' ? body.title : '',
        message: typeof body.message === 'string' ? body.message : '',
        audience: body.audience === 'phone' ? 'phone' : 'all',
        phone: typeof body.phone === 'string' ? body.phone : undefined,
      });
      reply.code(200).send({
        status: 1,
        message: result.devices === 0 ? 'Saved. No phones can receive notifications yet.' : 'Notification sent.',
        data: result,
      });
    } catch (error: unknown) {
      sendError(reply, error);
    }
  });
}
