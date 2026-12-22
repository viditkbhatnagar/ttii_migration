import type { PrismaClient } from '@prisma/client';
import { describe, expect, it } from 'vitest';

import {
  AppNotificationError,
  AppNotificationService,
  normalisePhone,
} from '../../src/engagement/app-notification-service.js';
import type { PushMessage, PushProvider, PushSendResult } from '../../src/integrations/push-provider.js';

interface FakeUser {
  id: number;
  phone: string;
  notification_token: string | null;
  deleted_at: Date | null;
}

type Where = {
  phone?: { endsWith: string };
  notification_token?: { in: string[] };
};

function hasToken(u: FakeUser): boolean {
  return u.deleted_at === null && u.notification_token !== null && u.notification_token !== '';
}

function fakePrisma(users: FakeUser[]) {
  const createdNotifications: Array<Record<string, unknown>> = [];
  const prisma = {
    users: {
      count: () => Promise.resolve(users.filter(hasToken).length),
      findMany: ({ where }: { where: Where }) =>
        Promise.resolve(
          users
            .filter(hasToken)
            .filter((u) => !where.phone || u.phone.endsWith(where.phone.endsWith))
            .map((u) => ({ id: u.id, notification_token: u.notification_token })),
        ),
      updateMany: ({ where, data }: { where: Where; data: { notification_token: null } }) => {
        const dead = new Set(where.notification_token?.in ?? []);
        let count = 0;
        for (const u of users) {
          if (u.notification_token !== null && dead.has(u.notification_token)) {
            u.notification_token = data.notification_token;
            count += 1;
          }
        }
        return Promise.resolve({ count });
      },
    },
    notification: {
      create: ({ data }: { data: Record<string, unknown> }) => {
        createdNotifications.push(data);
        return Promise.resolve({ id: 500 + createdNotifications.length });
      },
    },
  };
  return { prisma: prisma as unknown as PrismaClient, createdNotifications };
}

function fakePush(enabled = true, deadTokens: string[] = []) {
  const sent: Array<{ tokens: readonly string[]; message: PushMessage }> = [];
  const push: PushProvider = {
    name: 'fake',
    enabled,
    send: (tokens, message) => {
      sent.push({ tokens, message });
      return Promise.resolve(
        tokens.map(
          (token): PushSendResult => ({ token, ok: !deadTokens.includes(token), invalidToken: deadTokens.includes(token) }),
        ),
      );
    },
  };
  return { push, sent };
}

function users(): FakeUser[] {
  return [
    { id: 1, phone: '9876543210', notification_token: 'tok-1', deleted_at: null },
    { id: 2, phone: '9123456789', notification_token: 'tok-old-project', deleted_at: null },
    { id: 3, phone: '9000000003', notification_token: null, deleted_at: null },
    { id: 4, phone: '9000000004', notification_token: 'tok-deleted-user', deleted_at: new Date() },
  ];
}

describe('AppNotificationService', () => {
  it('adds an "everyone" notification to the app list, pushes it to every phone, and clears dead tokens', async () => {
    const userRows = users();
    const { prisma, createdNotifications } = fakePrisma(userRows);
    const { push, sent } = fakePush(true, ['tok-old-project']);
    const service = new AppNotificationService(push, prisma);

    const result = await service.send('7', { title: ' Exam timetable ', message: 'Out now ', audience: 'all' });

    expect(createdNotifications).toHaveLength(1);
    expect(createdNotifications[0]).toMatchObject({ title: 'Exam timetable', description: 'Out now', created_by: 7 });
    expect(sent[0]?.tokens).toEqual(['tok-1', 'tok-old-project']);
    expect(sent[0]?.message).toMatchObject({ title: 'Exam timetable', body: 'Out now', data: { notification_id: '501' } });
    expect(result).toEqual({ notificationId: 501, devices: 2, sent: 1, failed: 1, cleared: 1 });
    expect(userRows[1]?.notification_token).toBeNull();
  });

  it('sends a test to one phone number without adding it to everyone\'s list', async () => {
    const { prisma, createdNotifications } = fakePrisma(users());
    const { push, sent } = fakePush();
    const service = new AppNotificationService(push, prisma);

    const result = await service.send('7', { title: 'Test', message: 'Hi', audience: 'phone', phone: '+91 98765-43210' });

    expect(createdNotifications).toHaveLength(0);
    expect(sent[0]?.tokens).toEqual(['tok-1']);
    expect(result).toMatchObject({ notificationId: null, devices: 1, sent: 1 });
  });

  it('says so when that phone number cannot receive notifications', async () => {
    const service = new AppNotificationService(fakePush().push, fakePrisma(users()).prisma);
    await expect(service.send('7', { title: 'T', message: 'M', audience: 'phone', phone: '9000000003' })).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('refuses empty or over-long input, and refuses to send while push is switched off', async () => {
    const { prisma, createdNotifications } = fakePrisma(users());
    const on = new AppNotificationService(fakePush().push, prisma);
    await expect(on.send('7', { title: ' ', message: 'M', audience: 'all' })).rejects.toBeInstanceOf(AppNotificationError);
    await expect(on.send('7', { title: 'T', message: '', audience: 'all' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(on.send('7', { title: 'x'.repeat(151), message: 'M', audience: 'all' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(on.send('7', { title: 'T', message: 'M', audience: 'phone', phone: '12345' })).rejects.toMatchObject({ statusCode: 400 });

    const off = new AppNotificationService(fakePush(false).push, prisma);
    await expect(off.send('7', { title: 'T', message: 'M', audience: 'all' })).rejects.toMatchObject({ statusCode: 503 });
    expect(createdNotifications).toHaveLength(0);
  });

  it('reports whether push is on and how many phones can receive it', async () => {
    const service = new AppNotificationService(fakePush().push, fakePrisma(users()).prisma);
    expect(await service.status()).toEqual({ pushEnabled: true, devices: 2 });
  });
});

describe('normalisePhone', () => {
  it('keeps the last 10 digits', () => {
    expect(normalisePhone('+91 98765 43210')).toBe('9876543210');
    expect(normalisePhone('09876543210')).toBe('9876543210');
    expect(normalisePhone(undefined)).toBe('');
  });
});
