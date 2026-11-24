import type { PrismaClient } from '@prisma/client';

import type { LEVELS } from './credential-types.js';

// Credential Manager — WHO is in scope (Naji 2026-11-24). A learner gets TTII credentials when the
// certificate combination on their application includes the TTII partner; there is no per-offering
// switch. Partner certificates (MSU, KHDA, AGI) are issued outside the LMS. Completion rules,
// templates and grading belong to a COURSE, so "in scope" is also answered per course.

export const TTII_PARTNER_CODE = 'TTII';

/** The slice of PrismaClient this module reads (lets tests pass a fake). */
type ScopeDb = Pick<PrismaClient, 'certification_partners' | 'certificate_combinations' | 'certificate_combination_partners'>;

export interface TtiiScope {
  partnerIds: number[];
  /** Combinations linked to a TTII partner (any status, not deleted). */
  combinationIds: Set<number>;
  /** Courses that have at least one TTII combination. */
  courseIds: Set<number>;
}

export async function ttiiPartnerIds(db: ScopeDb): Promise<number[]> {
  const rows = await db.certification_partners.findMany({ where: { deleted_at: null }, select: { id: true, partner_code: true } });
  return rows.filter((r) => (r.partner_code ?? '').trim().toUpperCase() === TTII_PARTNER_CODE).map((r) => r.id);
}

/** Partners, links and combinations in three batched reads. */
export async function loadTtiiScope(db: ScopeDb): Promise<TtiiScope> {
  const empty = (partnerIds: number[]): TtiiScope => ({ partnerIds, combinationIds: new Set(), courseIds: new Set() });
  const partnerIds = await ttiiPartnerIds(db);
  if (partnerIds.length === 0) return empty(partnerIds);
  const links = await db.certificate_combination_partners.findMany({ where: { partner_id: { in: partnerIds } }, select: { combination_id: true } });
  if (links.length === 0) return empty(partnerIds);
  const rows = await db.certificate_combinations.findMany({
    where: { id: { in: [...new Set(links.map((l) => l.combination_id))] }, deleted_at: null }, select: { id: true, course_id: true },
  });
  return {
    partnerIds,
    combinationIds: new Set(rows.map((r) => r.id)),
    courseIds: new Set(rows.map((r) => r.course_id).filter((v): v is number => v !== null)),
  };
}

export async function ttiiCombinationIds(db: ScopeDb): Promise<Set<number>> {
  return (await loadTtiiScope(db)).combinationIds;
}

export async function ttiiCourseIds(db: ScopeDb): Promise<Set<number>> {
  return (await loadTtiiScope(db)).courseIds;
}

/** A document is in scope when its course is a TTII course; a document with no course id stays in scope. */
export function isDocumentCourseInScope(courseId: number | null | undefined, ttiiCourses: ReadonlySet<number>): boolean {
  return courseId === null || courseId === undefined || ttiiCourses.has(courseId);
}

/** Prisma `where` fragment for credential_documents: TTII course, or no course recorded. */
export function documentScopeWhere(ttiiCourses: ReadonlySet<number>): { OR: Array<{ course_id: { in: number[] } } | { course_id: null }> } {
  return { OR: [{ course_id: { in: [...ttiiCourses] } }, { course_id: null }] };
}

/** Credential level derived from the course title (a per-offering Level setting overrides it). */
export function levelFromCourseTitle(title: string | null | undefined): (typeof LEVELS)[number] {
  const t = title ?? '';
  if (/\b(pg|post\s*graduate)\b.*diploma/i.test(t)) return 'PG Diploma';
  if (/diploma/i.test(t)) return 'Diploma';
  if (/\b(degree|bachelor|master|b\.?\s?ed|m\.?\s?ed)\b/i.test(t)) return 'Degree';
  return 'Certificate';
}

/** True when the application's combination includes TTII. */
export function isTtiiCombination(combinationId: number | null | undefined, ttiiCombinations: ReadonlySet<number>): boolean {
  return combinationId !== null && combinationId !== undefined && ttiiCombinations.has(combinationId);
}

// ── Course binding of config rows (rules / templates / gradings) ─────────────
// New rows keep their course in credential_config.data (the app DB user cannot add a column); legacy
// rows were bound to an OFFERING and map to that offering's course.

/** The course a rule/template row applies to, or null (a level template, or an unmapped legacy row). */
export function boundCourseId(
  row: { offering_id: number | null },
  data: { courseId?: unknown },
  courseOfOffering: ReadonlyMap<number, number>,
): number | null {
  const own = Math.trunc(Number(data.courseId ?? 0));
  if (Number.isInteger(own) && own > 0) return own;
  return row.offering_id !== null ? courseOfOffering.get(row.offering_id) ?? null : null;
}

/** Courses of a grading scheme: courseIds, plus the courses of any legacy offeringIds. */
export function gradingCourseIds(
  data: { courseIds?: unknown; offeringIds?: unknown },
  courseOfOffering: ReadonlyMap<number, number>,
): number[] {
  const ints = (v: unknown): number[] => (Array.isArray(v) ? v.map((x) => Math.trunc(Number(x))).filter((n) => Number.isInteger(n) && n > 0) : []);
  const legacy = ints(data.offeringIds).map((o) => courseOfOffering.get(o)).filter((c): c is number => c !== undefined);
  return [...new Set([...ints(data.courseIds), ...legacy])];
}

/** offering id → course id for the given offerings (one query). */
export async function loadCourseOfOffering(db: Pick<PrismaClient, 'offerings'>, offeringIds: number[]): Promise<Map<number, number>> {
  const ids = [...new Set(offeringIds)];
  if (ids.length === 0) return new Map();
  const rows = await db.offerings.findMany({ where: { id: { in: ids } }, select: { id: true, course_id: true } });
  return new Map(rows.map((r) => [r.id, r.course_id]));
}
