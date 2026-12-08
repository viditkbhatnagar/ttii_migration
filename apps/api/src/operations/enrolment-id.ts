import type { Prisma } from '@prisma/client';

// Enrolment numbers.
//
// TTII 2026-12-09 (Naji): a new enrolment is numbered from its course's Course Code,
// the way the admissions master sheet numbers them:
//
//   TI + course code + YY + MM + running number (4 digits)    e.g. TIDMT26120160
//
// The running number is one counter shared by every course (the master sheet's
// admission number: DMT and PDMT rows interleave, 0016 .. 0159). Course codes are
// reduced to letters and digits, so "CERT STEME" prints as CERTSTEME.
//
// Before this every enrolment was TIDMTT + YY + MM + users.id, whatever the course
// (TTII 2026-10-16 added the -2 / -3 suffix for a second course in one month). That
// formula is kept only for a course with no code.

/** Old-format ids and any id already taken get the smallest free -N suffix. */
export function pickUniqueEnrollmentId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** YY + MM of the enrolment, on the India calendar. */
export function enrolmentYearMonth(now: Date): string {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return `${String(ist.getUTCFullYear()).slice(-2)}${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** "CERT STEME" -> "CERTSTEME", "CART-M" -> "CARTM"; '' when the course has no usable code. */
export function enrolmentCode(courseCode: string | null | undefined): string {
  return (courseCode ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** TI + code + YY + MM + the running number padded to 4. */
export function formatEnrollmentId(code: string, now: Date, serial: number): string {
  return `TI${code}${enrolmentYearMonth(now)}${String(serial).padStart(4, '0')}`;
}

/** The legacy number for a course with no code: TIDMTT + YY + MM + users.id padded to 4. */
export function baseEnrollmentId(userId: number, now: Date): string {
  return `TIDMTT${enrolmentYearMonth(now)}${String(userId).padStart(4, '0')}`;
}

/** Codes the master sheet used before the LMS had them (PG Diploma was TIPDM until Dec 2025). */
const LEGACY_CODES = ['PDM'];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The highest running number held by an id of the course-code format. Only exact
 * TI + <known code> + YYMM + digits ids count, so the old TIDMTT + users.id numbers
 * (which would read as 0353 etc.) and hand-made ids (DEMO-001-DMT) never move the counter.
 */
export function highestSerial(ids: Iterable<string>, codes: Iterable<string>): number {
  const known = [...new Set([...codes, ...LEGACY_CODES].filter((c) => c !== ''))].sort((a, b) => b.length - a.length);
  if (known.length === 0) return 0;
  const pattern = new RegExp(`^TI(?:${known.map(escapeRegex).join('|')})\\d{2}(?:0[1-9]|1[0-2])(\\d{4,})$`);
  let max = 0;
  for (const raw of ids) {
    const m = pattern.exec(raw.trim().toUpperCase());
    const serial = m?.[1] ? Number(m[1]) : 0;
    if (serial > max) max = serial;
  }
  return max;
}

type EnrolmentIdClient = Pick<Prisma.TransactionClient, 'enrol' | 'course'>;

/**
 * Allocate the enrolment number for a new enrolment of `courseId`. Soft-deleted
 * enrolments still hold their numbers, so they count as taken.
 */
export async function allocateEnrollmentId(client: EnrolmentIdClient, courseId: number | null, userId: number, now: Date): Promise<string> {
  const courses = await client.course.findMany({ select: { id: true, course_code: true } });
  const code = enrolmentCode(courses.find((c) => c.id === courseId)?.course_code);
  const rows = await client.enrol.findMany({
    where: { enrollment_id: { startsWith: 'TI' } },
    select: { enrollment_id: true },
  });
  const taken = new Set(rows.map((r) => (r.enrollment_id ?? '').trim()).filter((id) => id !== ''));
  if (!code) return pickUniqueEnrollmentId(baseEnrollmentId(userId, now), taken);
  const serial = highestSerial(taken, courses.map((c) => enrolmentCode(c.course_code))) + 1;
  return pickUniqueEnrollmentId(formatEnrollmentId(code, now, serial), taken);
}
