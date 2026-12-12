import { asNumber, asString } from '../../../admin/shared/utils/admin-data-utils.js';

// A single graded assignment, normalised from a backend row.
//
// HONEST-DATA NOTES (verified against assessment-service.ts):
//  - Completed assignments expose `marks` as the combined string "obtained/total"
//    (e.g. "85/100"), NOT a numeric pair, plus `is_reviewed`. Naji UAT
//    2026-08-13 — `is_reviewed` means "an ADMIN has verified the evaluation",
//    not "an instructor typed a number": until then the API holds it at 0 and
//    sends marks as "/100", so nothing on this page — ring, bars, average,
//    letter grade, highest score — can surface an unpublished grade.
//  - Exam rows carry the student's own result once TTII publishes it
//    (`result_published`, `result_score` out of `total_mark`, `result_status`;
//    TTII 2026-10-08). Unpublished papers send 0/'' and are left out. Risha
//    2026-12-12: PG students who sat all their papers saw only their graded
//    assignments here, so published exam results are now the subject-wise scores.
//  - Assignment rows have NO subject field, so "subject-wise" charts key off the
//    assignment title — the only honest grouping unit we have. We do not fabricate
//    subjects, ranks, percentiles, or a 4-point GPA.
export interface GradedItem {
  id: string;
  title: string;
  obtained: number;
  total: number;
  pct: number;
  grade: string;
  date: string;
  /** Exams only: 'passed' / 'failed' when the paper has a pass mark. */
  status?: 'passed' | 'failed' | '';
}


// Honest letter-grade derivation from a percentage only.
export function letterGrade(pct: number): string {
  if (pct >= 90) return 'A+';
  if (pct >= 85) return 'A';
  if (pct >= 80) return 'A-';
  if (pct >= 75) return 'B+';
  if (pct >= 70) return 'B';
  if (pct >= 60) return 'C';
  return 'D';
}

// Map a percentage to one of our allowed status tones (no new colors).
export function pctTone(pct: number): { bar: string; text: string } {
  if (pct >= 80) return { bar: 'bg-emerald-500', text: 'text-emerald-600' };
  if (pct >= 60) return { bar: 'bg-sky-500', text: 'text-sky-600' };
  if (pct >= 40) return { bar: 'bg-amber-500', text: 'text-amber-600' };
  return { bar: 'bg-red-500', text: 'text-red-600' };
}

// Parse the backend "obtained/total" marks string into two numbers, or null
// when it isn't a usable graded score.
function parseMarks(value: unknown): { obtained: number; total: number } | null {
  const raw = asString(value);
  const slash = raw.indexOf('/');
  if (slash === -1) return null;

  const obtainedPart = raw.slice(0, slash).trim();
  const totalPart = raw.slice(slash + 1).trim();
  if (obtainedPart === '' || totalPart === '') return null;

  const obtained = asNumber(obtainedPart);
  const total = asNumber(totalPart);
  if (total <= 0) return null;
  if (!Number.isFinite(obtained)) return null;

  return { obtained, total };
}

// Build a normalised graded item from a completed-assignment row, or null when
// it hasn't actually been graded yet.
export function toGradedItem(row: Record<string, unknown>): GradedItem | null {
  // Only count work whose result the institute has actually published.
  if (asNumber(row.is_reviewed) !== 1) return null;

  const parsed = parseMarks(row.marks);
  if (parsed === null) return null;

  const { obtained, total } = parsed;
  const pct = Math.max(0, Math.min(100, Math.round((obtained / total) * 100)));
  const id = asString(row.id) || `assignment-${asString(row.title)}`;
  const title = asString(row.title) || 'Assignment';
  const date = asString(row.date) || asString(row.formatted_date);

  return { id, title, obtained, total, pct, grade: letterGrade(pct), date };
}

/** "Pg Diploma ... - Regular Examination - November 2026 — Child Psychology" -> "Child Psychology". */
export function examSubjectLabel(title: string): string {
  const parts = title.split(/\s+[—–]\s+/);
  return (parts[parts.length - 1] ?? title).trim() || title.trim() || 'Exam';
}

/** A published exam result as a graded item, or null while the paper's result is sealed. */
export function toExamResultItem(row: Record<string, unknown>): GradedItem | null {
  if (asNumber(row.result_published) !== 1) return null;
  const total = asNumber(row.total_mark);
  const obtained = asNumber(row.result_score);
  if (!(total > 0) || !Number.isFinite(obtained)) return null;
  const pct = Math.max(0, Math.min(100, Math.round((obtained / total) * 100)));
  const status = asString(row.result_status);
  return {
    id: `exam-${asString(row.id)}`,
    title: examSubjectLabel(asString(row.title)),
    obtained,
    total,
    pct,
    grade: letterGrade(pct),
    // The exam list sends DD/MM/YYYY; the page formats DD-MM-YYYY like assignments.
    date: asString(row.date).replace(/\//g, '-'),
    status: status === 'passed' || status === 'failed' ? status : '',
  };
}

function dateKey(dmy: string): string {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(dmy);
  return m ? `${m[3]}${m[2]}${m[1]}` : '';
}

/** Published exam results, one per subject: a later sitting (supplementary) replaces an earlier one. */
export function examResultItems(rows: readonly Record<string, unknown>[]): GradedItem[] {
  const bySubject = new Map<string, GradedItem>();
  for (const row of rows) {
    const item = toExamResultItem(row);
    if (!item) continue;
    const key = item.title.toLowerCase();
    const held = bySubject.get(key);
    if (!held || dateKey(item.date) >= dateKey(held.date)) bySubject.set(key, item);
  }
  return [...bySubject.values()];
}
