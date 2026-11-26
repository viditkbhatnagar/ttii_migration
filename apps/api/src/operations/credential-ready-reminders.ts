import type { PrismaClient } from '@prisma/client';

import { CredentialEligibilityService } from './credential-eligibility-service.js';
import { loadDeliverySettings } from './credential-delivery-reads.js';
import { notifyCredential, ADMIN_AUDIENCES } from './credential-notifications.js';

// Credential Manager — "Ready but not issued" reminder (Naji QA 2026-11-26: 20 learners had been
// Ready for 179-298 days with no reminder). A sweep raises one admin notice per learner once they
// have waited longer than delivery settings `readyNotIssuedDays`. The notice key carries the
// learner and the date they became Ready, so a learner is told about once per Ready spell and
// the sweep can run as often as it likes (dedupe_key is unique per audience).

export interface ReadyReminderResult { ready: number; overdue: number; notified: number }

export async function sendReadyNotIssuedReminders(
  prisma: PrismaClient,
  now: Date = new Date(),
  service: Pick<CredentialEligibilityService, 'evaluate'> = new CredentialEligibilityService(prisma, { now: () => now }),
): Promise<ReadyReminderResult> {
  const [evaluated, settings] = await Promise.all([service.evaluate(), loadDeliverySettings(prisma)]);
  const ready = evaluated.filter((e) => e.status === 'Ready');
  const overdue = ready.filter((e) => e.daysWaiting > settings.readyNotIssuedDays);
  let notified = 0;
  for (const e of overdue) {
    for (const audience of ADMIN_AUDIENCES) {
      const written = await notifyCredential({
        key: `ready-not-issued:${e.candidate.enrolId}:${e.candidate.completionDate || 'na'}`,
        audience,
        title: 'Ready but not issued',
        body: `${e.candidate.learnerName} (${e.candidate.enrolmentNo}, ${e.candidate.courseTitle}) has been ready for ${e.daysWaiting} days and the credential is not issued.`,
        link: '/admin/credentials/ready',
      }, prisma);
      if (written) notified += 1;
    }
  }
  return { ready: ready.length, overdue: overdue.length, notified };
}
