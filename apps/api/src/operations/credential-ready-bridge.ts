import { CredentialEligibilityService, type ReadyList } from './credential-eligibility-service.js';
import { registerReadyProvider, registerRuleMissingProvider, type ReadyCandidate, type RuleMissingCourse } from './credential-insights-data.js';
import type { Outcome } from './credential-common.js';

// Connects the eligibility engine (Ready to Issue) to the Dashboard / Reports
// dataset: only learners currently "Ready" count as ready to issue, and learners of
// courses with no completion rule ("Rule missing") are summarised for the dashboard warning.

export function connectCredentialReadyProvider(service: CredentialEligibilityService = new CredentialEligibilityService()): void {
  // The two providers are called together; share one evaluation between them.
  let pending: Promise<Outcome<ReadyList>> | null = null;
  const list = (): Promise<Outcome<ReadyList>> => {
    pending ??= service.list().finally(() => { pending = null; });
    return pending;
  };

  registerReadyProvider(async (): Promise<ReadyCandidate[]> => {
    const result = await list();
    if (result.status !== 1 || !result.data) return [];
    return result.data.rows
      .filter((r) => r.status === 'Ready')
      .map((r) => ({
        enrolId: r.enrolId, enrolmentNo: r.enrolmentNo, learner: r.learner, course: r.course, batch: r.batch,
        centreId: r.centreId, centre: r.centre, completionDate: r.completionDate, daysWaiting: r.daysWaiting,
        holdReasons: r.holdReason ? [r.holdReason] : [],
      }));
  });

  registerRuleMissingProvider(async (): Promise<RuleMissingCourse[]> => {
    const result = await list();
    if (result.status !== 1 || !result.data) return [];
    const byCourse = new Map<string, number>();
    for (const r of result.data.rows) if (r.status === 'Rule missing') byCourse.set(r.course, (byCourse.get(r.course) ?? 0) + 1);
    return [...byCourse].map(([course, learners]) => ({ course, learners })).sort((a, b) => a.course.localeCompare(b.course));
  });
}
