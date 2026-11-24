import { describe, expect, test } from 'vitest';
import type { PrismaClient } from '@prisma/client';

import { CredentialEligibilityService } from '../../src/operations/credential-eligibility-service.js';
import type { LmsCandidate } from '../../src/operations/credential-lms-adapter.js';
import { makeFakeDb } from '../operations/credential-fake-db.js';

// Rules and grading belong to a COURSE: every offering/batch of the course binds the same rule, a
// legacy offering-bound row maps to that offering's course, and a candidate without an offering works.

const candidate = (over: Partial<LmsCandidate> = {}): LmsCandidate => ({
  enrolId: 1, userId: 50, enrolmentNo: 'E1', learnerName: 'Anjali', email: 'a@x.in', offeringId: 7, offeringTitle: 'Jan batch', courseId: 16,
  courseTitle: 'Diploma in Montessori', lessonWise: false, batchStart: '2026-03-01', completionDate: '2026-04-01', examSession: '', centreId: null, centre: '',
  facts: { examCells: [], examsIncluded: 0, examsPublished: 0, assignmentsPct: null, attendancePct: null, progressPct: 100, feesCleared: true, admissionVerified: true },
  ...over,
});

const ruleData = (courseId: number | undefined, min = 100) => JSON.stringify({
  ...(courseId === undefined ? {} : { courseId }), ruleType: 'Custom', reattempt: 'Latest', autoIssue: false,
  components: [{ componentType: 'Course progress', subject: '', minimum: min, mandatory: true, coverage: 'All', count: 1, thresholdMode: 'Each', examRequirement: 'All', theory: 0, practical: 0 }],
});

function setup(cands: LmsCandidate[]) {
  const db = makeFakeDb();
  const prisma = new Proxy({} as Record<string, unknown>, {
    get: (_t, name: string) => (name in db ? (db as unknown as Record<string, unknown>)[name] : { findMany: () => Promise.resolve([]) }),
  }) as unknown as PrismaClient;
  const svc = new CredentialEligibilityService(prisma, { now: () => new Date('2026-11-20T06:00:00Z'), loader: () => Promise.resolve(cands) });
  const rule = (row: Record<string, unknown>) => db.credential_config.seed({ category: 'rule', deleted_at: null, is_active: true, offering_id: null, version: 1, effective_from: new Date('2026-01-01T00:00:00Z'), name: '', ...row });
  return { db, svc, rule };
}

describe('completion rules bind by course', () => {
  test('a course rule applies to every offering of the course, and to a learner with no offering', async () => {
    const { svc, rule } = setup([candidate(), candidate({ enrolId: 2, offeringId: 8 }), candidate({ enrolId: 3, offeringId: null, offeringTitle: '' })]);
    const r = rule({ data: ruleData(16) });
    const out = await svc.evaluate();
    expect(out.map((e) => e.rule?.id)).toEqual([r.id, r.id, r.id]);
    expect(out.map((e) => e.status)).toEqual(['Ready', 'Ready', 'Ready']);
  });

  test('a rule of another course never binds', async () => {
    const { svc, rule } = setup([candidate()]);
    rule({ data: ruleData(18) });
    expect((await svc.evaluate())[0]?.rule).toBeUndefined();
  });

  test('a legacy offering-bound rule binds through the offering course', async () => {
    const { db, svc, rule } = setup([candidate({ offeringId: 8 })]);
    db.offerings.seed({ id: 7, course_id: 16 });
    const legacy = rule({ offering_id: 7, data: ruleData(undefined) });
    expect((await svc.evaluate())[0]?.rule?.id).toBe(legacy.id);
  });

  test('effective-from versioning still follows the batch start', async () => {
    const { svc, rule } = setup([candidate({ batchStart: '2026-03-01' }), candidate({ enrolId: 2, batchStart: '2026-08-01' })]);
    const v1 = rule({ data: ruleData(16, 100) });
    const v2 = rule({ version: 2, effective_from: new Date('2026-06-01T00:00:00Z'), data: ruleData(16, 50) });
    expect((await svc.evaluate()).map((e) => e.rule?.id)).toEqual([v1.id, v2.id]);
  });
});

describe('grading schemes bind by course', () => {
  const grading = (data: Record<string, unknown>, name: string) => ({
    category: 'grading', name, deleted_at: null, is_active: true, offering_id: null,
    data: JSON.stringify({ scaleMax: 4, passMinimum: 50, passRule: 'overall', cgpaMethod: 'simple_average', bands: [{ min: 0, max: 100, grade: 'A', points: 4 }], ...data }),
  });
  test('picks the scheme whose courseIds include the candidate course, else the default', async () => {
    const { db, svc } = setup([candidate(), candidate({ enrolId: 2, courseId: 18 })]);
    db.credential_config.seed(grading({ courseIds: [16] }, 'Diploma 4-point'));
    const out = await svc.evaluate();
    expect(out.map((e) => e.academic.gradingName)).toEqual(['Diploma 4-point', 'TTII 10-point scale']);
  });
  test('a legacy offeringIds scheme maps to its offering courses', async () => {
    const { db, svc } = setup([candidate()]);
    db.offerings.seed({ id: 7, course_id: 16 });
    db.credential_config.seed(grading({ offeringIds: [7] }, 'Legacy'));
    expect((await svc.evaluate())[0]?.academic.gradingName).toBe('Legacy');
  });
});
