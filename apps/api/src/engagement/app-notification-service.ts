import type { PrismaClient } from '@prisma/client';

import { getPrismaClient } from '../data/prisma-client.js';
import type { PushProvider } from '../integrations/push-provider.js';

/**
 * Notifications to the TTII mobile apps, sent from the admin Notifications page.
 *
 * - "Everyone": the notification is added to the app's Notifications list
 *   (`notification` table, which every app user sees) and pushed to every
 *   phone that has a token.
 * - "One phone number": a test push to one person's phone only; it is NOT
 *   added to the list, because that list is shared by everyone.
 *
 * The app saves each phone's FCM token in `users.notification_token` (one per
 * user: the phone they last logged in on).
 */

export type AppNotificationAudience = 'all' | 'phone';

export interface SendAppNotificationInput {
  title: string;
  message: string;
  audience: AppNotificationAudience;
  /** Audience 'phone': the person's mobile number (a +91 / 0 prefix is fine). */
  phone?: string | undefined;
}

export interface SendAppNotificationResult {
  /** Row added to the app's Notifications list (audience 'all' only). */
  notificationId: number | null;
  /** Phones we tried to reach. */
  devices: number;
  sent: number;
  failed: number;
  /** Tokens Firebase rejected for good (app removed, or from the old Firebase project); now cleared. */
  cleared: number;
}

export interface AppNotificationStatus {
  pushEnabled: boolean;
  /** App users whose phone can receive notifications. */
  devices: number;
}

export class AppNotificationError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'AppNotificationError';
  }
}

const MAX_TITLE_LENGTH = 150;
const MAX_MESSAGE_LENGTH = 1000; // notification.description is VARCHAR(1000)

function toNullableIntId(id: string | number | null | undefined): number | null {
  if (id === null || id === undefined || id === '') return null;
  if (typeof id === 'number') return id;
  const n = Number.parseInt(String(id), 10);
  return Number.isFinite(n) ? n : null;
}

/** Last 10 digits of a phone number, ignoring +91, a leading 0, spaces and dashes. */
export function normalisePhone(value: string | undefined): string {
  return (value ?? '').replace(/\D/g, '').slice(-10);
}

const HAS_TOKEN = { notification_token: { not: null }, NOT: { notification_token: '' } } as const;

export class AppNotificationService {
  constructor(
    private readonly push: PushProvider,
    private readonly prisma: PrismaClient = getPrismaClient(),
  ) {}

  async status(): Promise<AppNotificationStatus> {
    const devices = await this.prisma.users.count({ where: { deleted_at: null, ...HAS_TOKEN } });
    return { pushEnabled: this.push.enabled, devices };
  }

  async send(actorUserId: string, input: SendAppNotificationInput): Promise<SendAppNotificationResult> {
    const title = input.title.trim();
    const message = input.message.trim();
    if (title === '') throw new AppNotificationError(400, 'Please enter a title.');
    if (message === '') throw new AppNotificationError(400, 'Please enter a message.');
    if (title.length > MAX_TITLE_LENGTH) {
      throw new AppNotificationError(400, `Please keep the title under ${MAX_TITLE_LENGTH} characters.`);
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      throw new AppNotificationError(400, `Please keep the message under ${MAX_MESSAGE_LENGTH} characters.`);
    }
    if (!this.push.enabled) {
      throw new AppNotificationError(503, 'Push notifications are not set up on this server yet.');
    }

    let recipients: Array<{ id: number; notification_token: string | null }>;
    let notificationId: number | null = null;

    if (input.audience === 'phone') {
      const phone = normalisePhone(input.phone);
      if (phone.length < 10) {
        throw new AppNotificationError(400, 'Please enter a 10-digit mobile number.');
      }
      recipients = await this.prisma.users.findMany({
        where: { deleted_at: null, phone: { endsWith: phone }, ...HAS_TOKEN },
        select: { id: true, notification_token: true },
      });
      if (recipients.length === 0) {
        throw new AppNotificationError(
          404,
          'No app user with that number can receive notifications yet. They need the latest app, logged in, with notifications allowed.',
        );
      }
    } else {
      const now = new Date();
      const row = await this.prisma.notification.create({
        data: {
          title,
          description: message,
          created_by: toNullableIntId(actorUserId),
          created_at: now,
          updated_at: now,
        },
        select: { id: true },
      });
      notificationId = row.id;
      recipients = await this.prisma.users.findMany({
        where: { deleted_at: null, ...HAS_TOKEN },
        select: { id: true, notification_token: true },
      });
    }

    const tokens = [
      ...new Set(recipients.map((r) => (r.notification_token ?? '').trim()).filter((token) => token !== '')),
    ];
    const results = await this.push.send(tokens, {
      title,
      body: message,
      data: {
        type: 'notification',
        ...(notificationId !== null ? { notification_id: String(notificationId) } : {}),
      },
    });

    const deadTokens = results.filter((r) => r.invalidToken).map((r) => r.token);
    if (deadTokens.length > 0) {
      await this.prisma.users.updateMany({
        where: { notification_token: { in: deadTokens } },
        data: { notification_token: null },
      });
    }

    return {
      notificationId,
      devices: tokens.length,
      sent: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      cleared: deadTokens.length,
    };
  }
}
