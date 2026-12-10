// Pure helpers for the public verification page (formatting and state selection).
import type { VerifyResult, VerifySubject } from './credential-verify-api.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "7 December 2026" from YYYY-MM-DD, with no timezone shifting. Empty string when absent/invalid. */
export function longDate(value: string | null | undefined): string {
  const m = value ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value) : null;
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `${Number(m[3])} ${month} ${m[1]}` : '';
}

const SHORT_MONTHS = MONTHS.map((n) => n.slice(0, 3));

/** "8 Dec 2026, 20:37" in UTC. */
export function utcStamp(now: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getUTCDate()} ${SHORT_MONTHS[now.getUTCMonth()]} ${now.getUTCFullYear()}, ${p(now.getUTCHours())}:${p(now.getUTCMinutes())}`;
}

/** "9 December 2026, 00:37" in the viewer's local time. */
export function localStamp(now: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}, ${p(now.getHours())}:${p(now.getMinutes())}`;
}

export const lower = (value: string): string => value.toLowerCase();

export type ViewKind = 'certificate' | 'marksheet' | 'completion' | 'superseded' | 'revoked' | 'not_found';

export function viewKind(r: VerifyResult): ViewKind {
  if (r.status === 'revoked') return 'revoked';
  if (r.status === 'superseded') return 'superseded';
  if (r.status === 'not_found') return 'not_found';
  if (r.kind === 'completion') return 'completion';
  if (r.subjects && r.subjects.length > 0) return 'marksheet';
  return 'certificate';
}

export interface Tile { label: string; value: string; suffix?: string; note?: string }

const nonEmpty = (v: string | number | null | undefined): v is string | number => v !== null && v !== undefined && v !== '';

export function certificateTiles(r: VerifyResult): Tile[] {
  const tiles: Tile[] = [];
  if (nonEmpty(r.cgpa)) tiles.push({ label: 'CGPA', value: r.cgpa, ...(r.cgpaScale !== null ? { suffix: `/ ${r.cgpaScale}` } : {}) });
  if (nonEmpty(r.grade)) tiles.push({ label: 'Grade', value: r.grade, ...(r.gradeLabel ? { note: r.gradeLabel } : {}) });
  if (nonEmpty(r.examSession)) tiles.push({ label: 'Exam session', value: r.examSession });
  return tiles;
}

export function completionTiles(r: VerifyResult): Tile[] {
  const tiles: Tile[] = [];
  if (nonEmpty(r.durationText)) tiles.push({ label: 'Duration', value: r.durationText });
  if (r.learningHours !== null) tiles.push({ label: 'Learning hours', value: `${r.learningHours} hours` });
  const done = longDate(r.completionDate);
  if (done) tiles.push({ label: 'Completed on', value: done });
  return tiles;
}

export function marksheetTiles(r: VerifyResult): Tile[] {
  const tiles: Tile[] = [];
  if (r.credits !== null) tiles.push({ label: 'Total credits', value: String(r.credits) });
  if (nonEmpty(r.cgpa)) tiles.push({ label: 'CGPA', value: r.cgpa, ...(r.cgpaScale !== null ? { suffix: `/ ${r.cgpaScale}` } : {}) });
  if (nonEmpty(r.grade)) tiles.push({ label: 'Overall grade', value: r.grade, ...(r.gradeLabel ? { note: r.gradeLabel } : {}) });
  if (nonEmpty(r.result)) tiles.push({ label: 'Final result', value: r.result });
  return tiles;
}

export type OptionalColumn = 'credits' | 'internal' | 'theory' | 'practical';

/** Optional subject columns that have at least one non-null value. */
export function visibleColumns(subjects: VerifySubject[]): Record<OptionalColumn, boolean> {
  const has = (k: OptionalColumn) => subjects.some((s) => s[k] !== null);
  return { credits: has('credits'), internal: has('internal'), theory: has('theory'), practical: has('practical') };
}

export const cell = (v: string | number | null | undefined): string => (nonEmpty(v) ? String(v) : '–');

export interface ManualForm { id: string; name: string }
export interface ManualErrors { id?: string; name?: string }

export function validateManual(form: ManualForm): ManualErrors {
  const errors: ManualErrors = {};
  if (!form.id.trim()) errors.id = 'Enter the Verification ID printed on the document.';
  if (!form.name.trim()) errors.name = "Enter one word of the learner's name.";
  return errors;
}

/** The learner's-name check takes one word. */
export function firstWord(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}
