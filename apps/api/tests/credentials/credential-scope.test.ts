import { describe, expect, test } from 'vitest';
import type { PrismaClient } from '@prisma/client';

import { CredentialIssueService } from '../../src/operations/credential-issue-service.js';
import { loadCandidates } from '../../src/operations/credential-lms-adapter.js';
import {
  boundCourseId, documentScopeWhere, gradingCourseIds, isDocumentCourseInScope, levelFromCourseTitle, loadTtiiScope,
} from '../../src/operations/credential-scope.js';
import { makeFakeDb, seedTtiiCourses } from '../operations/credential-fake-db.js';

describe('levelFromCourseTitle', () => {
  test.each([
    ['PG Diploma in Montessori Teacher Training', 'PG Diploma'],
    ['Post Graduate Diploma in Early Childhood', 'PG Diploma'],
    ['Diploma in Montessori Teacher Training', 'Diploma'],
    ['Bachelor of Education', 'Degree'],
    ['M.Ed Special Education', 'Degree'],
    ['Foundation Course in Phonics', 'Certificate'],
    ['', 'Certificate'],
  ])('%s -> %s', (title, level) => expect(levelFromCourseTitle(title)).toBe(level));
});

describe('course binding helpers', () => {
  const offeringCourse = new Map([[5, 16]]);
  test('data.courseId wins; a legacy offering row maps to its offering course; a level template has none', () => {
    expect(boundCourseId({ offering_id: null }, { courseId: 18 }, offeringCourse)).toBe(18);
    expect(boundCourseId({ offering_id: 5 }, {}, offeringCourse)).toBe(16);
    expect(boundCourseId({ offering_id: 5 }, { courseId: 21 }, offeringCourse)).toBe(21);
    expect(boundCourseId({ offering_id: 9 }, {}, offeringCourse)).toBeNull();
    expect(boundCourseId({ offering_id: null }, {}, offeringCourse)).toBeNull();
  });
  test('grading courses merge courseIds with legacy offeringIds', () => {
    expect(gradingCourseIds({ courseIds: [18, 18], offeringIds: [5, 77] }, offeringCourse).sort()).toEqual([16, 18]);
    expect(gradingCourseIds({}, offeringCourse)).toEqual([]);
  });
  test('a document with no course id stays in scope', () => {
    const ttii = new Set([16]);
    expect(isDocumentCourseInScope(null, ttii)).toBe(true);
    expect(isDocumentCourseInScope(16, ttii)).toBe(true);
    expect(isDocumentCourseInScope(3, ttii)).toBe(false);
    expect(documentScopeWhere(ttii)).toEqual({ OR: [{ course_id: { in: [16] } }, { course_id: null }] });
  });
});

describe('loadTtiiScope', () => {
  test('TTII partner code is case-insensitive; deleted combinations are ignored; any status counts', async () => {
    const db = makeFakeDb();
    const ttii = db.certification_partners.seed({ partner_code: 'ttii', deleted_at: null });
    const msu = db.certification_partners.seed({ partner_code: 'MSU', deleted_at: null });
    const active = db.certificate_combinations.seed({ course_id: 16, status: 'active', deleted_at: null });
    const inactive = db.certificate_combinations.seed({ course_id: 18, status: 'inactive', deleted_at: null });
    const deleted = db.certificate_combinations.seed({ course_id: 21, status: 'active', deleted_at: new Date() });
    const partnerOnly = db.certificate_combinations.seed({ course_id: 23, status: 'active', deleted_at: null });
    for (const c of [active, inactive, deleted]) db.certificate_combination_partners.seed({ combination_id: c.id, partner_id: ttii.id });
    db.certificate_combination_partners.seed({ combination_id: partnerOnly.id, partner_id: msu.id });
    const scope = await loadTtiiScope(db as unknown as PrismaClient);
    expect([...scope.courseIds].sort()).toEqual([16, 18]);
    expect(scope.combinationIds.has(partnerOnly.id as number)).toBe(false);
    expect(scope.combinationIds.size).toBe(2);
  });
  test('no TTII partner means nothing is in scope', async () => {
    const db = makeFakeDb();
    db.certification_partners.seed({ partner_code: 'KHDA', deleted_at: null });
    expect((await loadTtiiScope(db as unknown as PrismaClient)).courseIds.size).toBe(0);
  });
});

// ── loadCandidates scope ─────────────────────────────────────────────────────
type Row = Record<string, unknown>;
const withDefaults = (apps: Row[]): Row[] => apps.map((a, i) => ({
  id: i + 1, student_id: 50, deleted_at: null, user_email: null, admin_approved_at: null, verification: null, stage: null, is_converted: 0,
  created_at: new Date('2026-01-20T00:00:00Z'), ...a,
}));

function candidateWorld(opts: { apps: Row[]; enrols: Row[] }): PrismaClient {
  const db = makeFakeDb();
  seedTtiiCourses(db, [16]); // partner 1 + combination 1 = TTII for course 16
  db.certification_partners.seed({ partner_code: 'MSU', deleted_at: null }); // partner 2
  const nonTtii = db.certificate_combinations.seed({ course_id: 16, status: 'active', deleted_at: null }); // combination 2: MSU only
  db.certificate_combination_partners.seed({ combination_id: nonTtii.id, partner_id: 2 });
  db.users.seed({ id: 50, role_id: 2, name: 'Anjali', user_email: 'a@x.in', email: null, application_id: 0, added_under_centre: null, deleted_at: null });
  db.course.seed({ id: 16, title: 'Diploma in Montessori', structure_type: 1 });
  db.course.seed({ id: 3, title: 'Other course', structure_type: 1 });
  db.offerings.seed({ id: 7, title: 'Jan batch', start_date: new Date('2026-01-05T00:00:00Z'), end_date: new Date('2026-06-30T00:00:00Z') });
  for (const e of opts.enrols) db.enrol.seed({ user_id: 50, deleted_at: null, enrollment_id: 'E1', created_at: new Date('2026-02-01T00:00:00Z'), ...e });
  const apps = withDefaults(opts.apps);
  const applications = {
    findMany: (a: { where?: { course_id?: { in?: number[] } } } = {}) => Promise.resolve(apps.filter((r) => !a.where?.course_id?.in || a.where.course_id.in.includes(r.course_id as number))),
  };
  const empty = { findMany: () => Promise.resolve([]) };
  return new Proxy({} as Record<string, unknown>, {
    get: (_t, name: string) => {
      if (name === 'applications') return applications;
      if (name === '$queryRaw') return () => Promise.resolve([]);
      if (name in db) return (db as unknown as Record<string, unknown>)[name];
      return empty;
    },
  }) as unknown as PrismaClient;
}
const exams = { sheetsForCourses: () => Promise.resolve([]) };
const load = (prisma: PrismaClient) => loadCandidates(prisma, {}, exams);

describe("candidate scope = the learner's TTII certificate combination", () => {
  const enrols = [{ id: 1, course_id: 16 }];
  test('a combination with TTII is in scope', async () => {
    const out = await load(candidateWorld({ enrols, apps: [{ course_id: 16, offering_id: 7, certificate_combination_id: 1 }] }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ enrolId: 1, offeringId: 7, offeringTitle: 'Jan batch', batchStart: '2026-01-05', completionDate: '2026-06-30' });
  });
  test('no offering: still in scope, batchStart falls back to the application created date', async () => {
    const out = await load(candidateWorld({ enrols, apps: [{ course_id: 16, offering_id: null, certificate_combination_id: 1 }] }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ offeringId: null, offeringTitle: '', batchStart: '2026-01-20', completionDate: '' });
  });
  test('no combination is out of scope', async () => {
    expect(await load(candidateWorld({ enrols, apps: [{ course_id: 16, offering_id: 7, certificate_combination_id: null }] }))).toEqual([]);
  });
  test('a combination without the TTII partner is out of scope', async () => {
    expect(await load(candidateWorld({ enrols, apps: [{ course_id: 16, offering_id: 7, certificate_combination_id: 2 }] }))).toEqual([]);
  });
  test('a non-TTII course is out of scope even with a TTII combination id', async () => {
    expect(await load(candidateWorld({ enrols: [{ id: 2, course_id: 3 }], apps: [{ course_id: 3, offering_id: 7, certificate_combination_id: 1 }] }))).toEqual([]);
  });
  test('the best-ranked application decides: a newer non-TTII application of the same course beats an older TTII one', async () => {
    const out = await load(candidateWorld({ enrols, apps: [
      { id: 1, course_id: 16, offering_id: 7, certificate_combination_id: 1 },
      { id: 2, course_id: 16, offering_id: 7, certificate_combination_id: 2 },
    ] }));
    expect(out).toEqual([]);
  });
});

// ── Template resolution order ────────────────────────────────────────────────
describe('resolveTemplate: course -> level -> built-in', () => {
  const data = (over: Record<string, unknown>) => JSON.stringify({ docType: 'certificate', fields: ['QR'], signatoryIds: [], backContent: '', backgroundKey: null, level: null, ...over });
  const setup = () => {
    const db = makeFakeDb();
    const svc = new CredentialIssueService(db as unknown as PrismaClient, { now: () => new Date('2026-11-20T06:00:00Z') });
    const cfg = (row: Row) => db.credential_config.seed({ category: 'template', deleted_at: null, is_active: true, offering_id: null, version: 1, effective_from: new Date('2026-01-01T00:00:00Z'), ...row });
    return { db, svc, cfg };
  };
  test('built-in layout when nothing matches', async () => {
    const { svc } = setup();
    expect(await svc.resolveTemplate(16, 'certificate', '2026-11-20', 'Diploma')).toMatchObject({ id: null, name: 'TTII layout' });
  });
  test('a level template applies when there is no course template', async () => {
    const { svc, cfg } = setup();
    const lvl = cfg({ name: 'Diploma level', data: data({ level: 'Diploma' }) });
    expect((await svc.resolveTemplate(16, 'certificate', '2026-11-20', 'Diploma')).id).toBe(lvl.id);
    expect((await svc.resolveTemplate(16, 'certificate', '2026-11-20', 'Degree')).id).toBeNull();
  });
  test('a course template beats the level template; the newest effective one wins; other courses are ignored', async () => {
    const { svc, cfg } = setup();
    cfg({ name: 'Diploma level', data: data({ level: 'Diploma' }) });
    cfg({ name: 'Course old', version: 1, data: data({ courseId: 16 }) });
    const newer = cfg({ name: 'Course new', version: 2, effective_from: new Date('2026-06-01T00:00:00Z'), data: data({ courseId: 16 }) });
    cfg({ name: 'Future', effective_from: new Date('2027-01-01T00:00:00Z'), data: data({ courseId: 16 }) });
    cfg({ name: 'Other course', effective_from: new Date('2026-09-01T00:00:00Z'), data: data({ courseId: 18 }) });
    expect((await svc.resolveTemplate(16, 'certificate', '2026-11-20', 'Diploma')).id).toBe(newer.id);
  });
  test('a legacy offering-bound template maps to its offering course', async () => {
    const { db, svc, cfg } = setup();
    db.offerings.seed({ id: 7, course_id: 16 });
    const legacy = cfg({ name: 'Legacy', offering_id: 7, data: data({}) });
    expect((await svc.resolveTemplate(16, 'certificate', '2026-11-20', null)).id).toBe(legacy.id);
    expect((await svc.resolveTemplate(18, 'certificate', '2026-11-20', null)).id).toBeNull();
  });
});
