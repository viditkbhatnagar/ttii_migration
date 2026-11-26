/* eslint-disable @typescript-eslint/require-await -- in-memory fakes mirror async Prisma */
import type { PrismaClient } from '@prisma/client';
import { describe, expect, test } from 'vitest';

import { sendReadyNotIssuedReminders } from '../../src/operations/credential-ready-reminders.js';
import type { CredentialEligibilityService } from '../../src/operations/credential-eligibility-service.js';

type Row = Record<string, unknown>;
const learner = (enrolId: number, status: string, daysWaiting: number, completionDate = '2026-05-01'): Row => ({
  status, daysWaiting, candidate: { enrolId, learnerName: `L${enrolId}`, enrolmentNo: `E${enrolId}`, courseTitle: 'Montessori', completionDate },
});

function world(settingsData: string | null) {
  const notices: Row[] = [];
  const prisma = {
    credential_config: { findFirst: async () => (settingsData ? { data: settingsData } : null) },
    credential_notifications: {
      create: async ({ data }: { data: Row }) => {
        if (notices.some((n) => n.dedupe_key === data.dedupe_key)) throw Object.assign(new Error('dup'), { code: 'P2002' });
        notices.push(data);
        return data;
      },
    },
  } as unknown as PrismaClient;
  const service = (rows: Row[]) => ({ evaluate: async () => rows }) as unknown as Pick<CredentialEligibilityService, 'evaluate'>;
  return { prisma, notices, service };
}

describe('Ready but not issued reminder', () => {
  test('notifies both admin audiences once per learner waiting longer than readyNotIssuedDays (default 7)', async () => {
    const w = world(null);
    const rows = [learner(1, 'Ready', 179), learner(2, 'Ready', 7), learner(3, 'Not Eligible', 300), learner(4, 'Ready', 8)];
    const first = await sendReadyNotIssuedReminders(w.prisma, new Date('2026-11-27T00:00:00Z'), w.service(rows));
    expect(first).toEqual({ ready: 3, overdue: 2, notified: 4 });
    expect(w.notices.map((n) => n.audience).sort()).toEqual(['credential_admins', 'credential_admins', 'management', 'management']);
    expect(w.notices[0]).toMatchObject({ title: 'Ready but not issued' });
    // The sweep is idempotent: running again writes nothing.
    expect((await sendReadyNotIssuedReminders(w.prisma, new Date('2026-11-28T00:00:00Z'), w.service(rows))).notified).toBe(0);
  });

  test('honours a configured threshold', async () => {
    const w = world(JSON.stringify({ overdueDays: 10, readyDays: 3, readyNotIssuedDays: 30, centreModes: {} }));
    const out = await sendReadyNotIssuedReminders(w.prisma, new Date('2026-11-27T00:00:00Z'), w.service([learner(1, 'Ready', 20), learner(2, 'Ready', 31)]));
    expect(out).toMatchObject({ overdue: 1, notified: 2 });
  });
});
