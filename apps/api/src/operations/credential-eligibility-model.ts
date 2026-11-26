import {
  BINARY_COMPONENTS, DOC_TYPE_LABEL, ISSUABLE_DOC_TYPES, gradeFor,
  type ComponentType, type DocType, type EligibilityStatus, type GradeBand, type GradingData, type RuleComponent, type RuleData,
} from './credential-types.js';

// Credential Manager — eligibility rules (spec §3), pure and tested. No I/O: the
// LMS adapter (credential-lms-adapter.ts) supplies the facts, the service binds
// the rule and calls evaluateEligibility.

/** TTII 10-point scale, used when no grading scheme is linked to the course. */
export const DEFAULT_GRADING: GradingData = {
  scaleMax: 10,
  passMinimum: 40,
  passRule: 'overall',
  cgpaMethod: 'credit_weighted',
  courseIds: [],
  bands: [
    { min: 90, max: 100, grade: 'O', points: 10 },
    { min: 80, max: 89.99, grade: 'A+', points: 9 },
    { min: 70, max: 79.99, grade: 'A', points: 8 },
    { min: 60, max: 69.99, grade: 'B+', points: 7 },
    { min: 50, max: 59.99, grade: 'B', points: 6 },
    { min: 40, max: 49.99, grade: 'C', points: 5 },
    { min: 0, max: 39.99, grade: 'F', points: 0 },
  ],
};
export const DEFAULT_GRADING_NAME = 'TTII 10-point scale';

// ── Rule binding ─────────────────────────────────────────────────────────────
export interface RuleRow {
  id: number;
  /** The course the rule is bound to (data.courseId, or a legacy offering row's course). */
  courseId: number | null;
  version: number;
  /** YYYY-MM-DD */
  effectiveFrom: string;
  active: boolean;
  name: string;
  data: RuleData;
}

/**
 * The rule a batch is judged by (spec §3): the latest active rule of the course with
 * effective_from <= the batch start, by version, so a changed rule only reaches the batches that
 * start after it. A batch that started BEFORE the course's first rule uses that first rule (Naji
 * 2026-11-26: a rule created today with today's date matched none of the batches already running,
 * and every student showed "No rule effective for this batch").
 */
export function bindBatchRule(rules: readonly RuleRow[], courseId: number, batchStart: string): RuleRow | undefined {
  const course = rules.filter((r) => r.courseId === courseId && r.active && r.effectiveFrom !== '');
  const effective = course
    .filter((r) => r.effectiveFrom <= batchStart)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.version - a.version)[0];
  if (effective) return effective;
  // Earlier than every rule (or no known batch start): the course's first rule, its latest version.
  return [...course].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || b.version - a.version)[0];
}

// ── Criteria ─────────────────────────────────────────────────────────────────
export type ValueMap = Record<string, number | boolean>;

export interface Criterion {
  id: string;
  label: string;
  required: string;
  actual: string;
  met: boolean;
  mandatory: boolean;
  /** "Academic record", "Awaiting result" or "Not tracked in the LMS yet". */
  source: string;
  /** What falls short, e.g. the subjects below the minimum; shown in the failure text. */
  shortfall?: string;
}

/** Per-subject / per-assignment facts a criterion can be judged on (beyond the overall value). */
export interface CriteriaContext {
  subjects?: readonly SubjectRow[];
  /** Per-assignment percentages (0-100); absent when the LMS only has an overall figure. */
  assignmentPcts?: readonly number[] | undefined;
}

/** Components with no LMS data behind them (brief → Real-data decisions). */
export const UNTRACKED_COMPONENTS: readonly ComponentType[] = ['Internal assessment', 'Feedback submitted', 'Project/practicum approved'];

export function criterionKey(c: Pick<RuleComponent, 'componentType' | 'subject'>): string {
  return c.subject ? `${c.componentType}:${c.subject}` : c.componentType;
}

const fmtPct = (n: number): string => `${Math.round(n * 10) / 10}%`;

/** Exams (All / Per subject): every subject must reach the minimum; 0 theory/practical = "use the component minimum". */
function evaluateEachSubject(c: RuleComponent, subjects: readonly SubjectRow[]): { met: boolean; actual: string; shortfall: string } {
  const theoryMin = c.theory > 0 ? Math.max(c.theory, c.minimum) : c.minimum;
  const practicalMin = c.practical > 0 ? Math.max(c.practical, c.minimum) : c.minimum;
  const short = subjects.filter((s) =>
    s.total < c.minimum
    || (s.theory !== null && s.theory < theoryMin)
    || (s.practical !== null && s.practical < practicalMin));
  if (short.length === 0) {
    return { met: true, actual: `All ${subjects.length} subject${subjects.length === 1 ? '' : 's'} at or above ${fmtPct(c.minimum)}`, shortfall: '' };
  }
  return {
    met: false,
    actual: `${short.length} of ${subjects.length} below: ${short.map((s) => `${s.title} ${fmtPct(s.total)}`).join(', ')}`,
    shortfall: short.map((s) => s.title).join(', '),
  };
}

export function evaluateCriteria(components: readonly RuleComponent[], values: ValueMap, ctx: CriteriaContext = {}): Criterion[] {
  return components.map((c, index) => {
    const key = criterionKey(c);
    const actual = values[key] ?? (c.subject ? values[`${c.componentType}:${c.subject.toLowerCase()}`] : undefined);
    const binary = BINARY_COMPONENTS.includes(c.componentType);
    const untracked = UNTRACKED_COMPONENTS.includes(c.componentType);
    const base: Criterion = {
      id: `${index}:${key}`,
      label: c.subject ? `${c.componentType} · ${c.subject}` : c.componentType,
      required: binary ? 'Yes' : `${c.minimum}%`,
      actual: actual === undefined ? 'Unavailable' : typeof actual === 'boolean' ? (actual ? 'Yes' : 'No') : `${actual}%`,
      met: actual !== undefined && (binary ? actual === true : typeof actual === 'number' && actual >= c.minimum),
      mandatory: c.mandatory,
      source: actual !== undefined ? 'Academic record' : untracked ? 'Not tracked in the LMS yet' : 'Awaiting result',
    };
    if (!c.subject && c.componentType === 'Exams' && c.examRequirement !== 'Overall' && ctx.subjects && ctx.subjects.length > 0) {
      const each = evaluateEachSubject(c, ctx.subjects);
      return { ...base, required: `Every subject ${c.minimum}%`, actual: each.actual, met: each.met, shortfall: each.shortfall };
    }
    if (!c.subject && c.componentType === 'Assignments' && c.thresholdMode === 'Each' && typeof actual === 'number') {
      if (ctx.assignmentPcts && ctx.assignmentPcts.length > 0) {
        const low = ctx.assignmentPcts.filter((p) => p < c.minimum);
        return {
          ...base,
          required: `Each assignment ${c.minimum}%`,
          actual: low.length === 0 ? `All ${ctx.assignmentPcts.length} at or above ${fmtPct(c.minimum)}` : `${low.length} of ${ctx.assignmentPcts.length} below: ${low.map(fmtPct).join(', ')}`,
          met: low.length === 0,
          shortfall: low.length === 0 ? '' : `${low.length} assignment${low.length === 1 ? '' : 's'} below ${c.minimum}%`,
        };
      }
      return { ...base, source: 'Academic record (overall figure; per-assignment marks unavailable)' };
    }
    return base;
  });
}

export interface EligibilityInput {
  /** A valid certificate or provisional certificate already exists for the enrolment. */
  issued: boolean;
  /** Active (unreleased) holds. */
  activeHolds: number;
  hasOverride: boolean;
  /** YYYY-MM-DD, '' when unknown. */
  completionDate: string;
  values: ValueMap;
  /** Per-subject / per-assignment facts, for the "every subject" checks. */
  context?: CriteriaContext;
  /** The marksheet outcome under the course's grading scheme. */
  academic?: Pick<Academic, 'result' | 'subjects'>;
  /** The scheme's pass rule, for the failure wording. */
  passRule?: GradingData['passRule'];
  /** enrol.enrollment_status (Active, Completed, On Hold, Dropout, …). */
  enrolmentStatus?: string | null;
}

/** Naji 2026-11-27: a Dropout enrolment is never eligible; an On Hold enrolment shows On Hold. */
export const isDropoutEnrolment = (status: string | null | undefined): boolean => /^\s*(drop\s*-?\s*out|dropped)/i.test(status ?? '');
export const isOnHoldEnrolment = (status: string | null | undefined): boolean => /^\s*on\s*-?\s*hold\s*$/i.test(status ?? '');
export const DROPOUT_FAILURE = 'Enrolment status is Dropout';
export const ENROLMENT_ON_HOLD = 'Enrolment on hold';

export interface EligibilityResult {
  status: EligibilityStatus;
  criteria: Criterion[];
  percent: number;
  failure: string;
}

/** A failed subject (or overall result) under the grading scheme blocks eligibility whatever the rule's exam component says. */
function gradingBlock(input: EligibilityInput): Criterion | null {
  const academic = input.academic;
  if (!academic || academic.result !== 'Fail') return null;
  const failed = academic.subjects.filter((s) => s.result === 'Fail').map((s) => s.title);
  const perSubject = input.passRule !== undefined && input.passRule !== 'overall';
  const detail = perSubject && failed.length > 0 ? failed.join(', ') : 'overall result is Fail';
  return {
    id: 'grading:pass-rule',
    label: 'Grading pass rule',
    required: perSubject ? 'Every subject passed' : 'Overall pass',
    actual: perSubject && failed.length > 0 ? `${failed.length} failed: ${failed.join(', ')}` : 'Fail',
    met: false,
    mandatory: true,
    source: 'Academic record',
    shortfall: detail,
  };
}

/** The state machine of spec §2.12. A course with no rule is "Rule missing", never issuable. */
export function evaluateEligibility(input: EligibilityInput, rule: RuleRow | undefined, today: string): EligibilityResult {
  const ruleCriteria = evaluateCriteria(rule?.data.components ?? [], input.values, input.context);
  const block = rule ? gradingBlock(input) : null;
  const criteria = block ? [...ruleCriteria, block] : ruleCriteria;
  const met = !!rule && ruleCriteria.length > 0 && criteria.filter((c) => c.mandatory).every((c) => c.met);
  const dropout = isDropoutEnrolment(input.enrolmentStatus);
  const enrolmentOnHold = isOnHoldEnrolment(input.enrolmentStatus);
  const status: EligibilityStatus = input.issued
    ? 'Issued'
    : dropout
      ? 'Not Eligible'
      : input.activeHolds > 0 || enrolmentOnHold
      ? 'On Hold'
      : !rule
        ? 'Rule missing'
        : input.hasOverride
          ? 'Ready'
          : input.completionDate !== '' && input.completionDate > today
            ? 'In Progress'
            : met
              ? 'Ready'
              : 'Not Eligible';
  return {
    status,
    criteria,
    percent: criteria.length ? Math.round((criteria.filter((c) => c.met).length / criteria.length) * 100) : 0,
    failure: dropout
      ? DROPOUT_FAILURE
      : enrolmentOnHold && input.activeHolds === 0
      ? ENROLMENT_ON_HOLD
      : !rule
      ? 'No completion rule for this course yet'
      : criteria.filter((c) => c.mandatory && !c.met).map((c) => (c.shortfall ? `${c.label} – ${c.shortfall}` : c.label)).join('; '),
  };
}

// ── Academic facts → values, subjects, CGPA ──────────────────────────────────
export interface ExamCell {
  /** Subject code, else the title. */
  subjectKey: string;
  code: string;
  title: string;
  /** YYYY-MM-DD of the sitting. */
  date: string;
  obtained: number;
  total: number;
  status: 'pass' | 'fail' | 'marks_only';
  /** Order tiebreak between two sittings on the same day (higher = later). */
  order: number;
}

export interface RawLearnerFacts {
  /** Published, scored sittings of the course. */
  examCells: ExamCell[];
  /** The course's real exams that include the learner / how many of them are published. */
  examsIncluded: number;
  examsPublished: number;
  assignmentsPct: number | null;
  /** Each required assignment's percentage (0-100), when the LMS has them. */
  assignmentPcts?: number[] | undefined;
  attendancePct: number | null;
  progressPct: number | null;
  feesCleared: boolean | null;
  admissionVerified: boolean | null;
}

export interface SubjectRow {
  code: string;
  title: string;
  credits: number | null;
  internal: number | null;
  theory: number | null;
  practical: number | null;
  total: number;
  points: number;
  grade: string;
  result: 'Pass' | 'Fail';
  /** The paper's own marks (TTII marksheet design, 2026-11-20); absent on older snapshots. */
  maxMarks?: number;
  obtained?: number;
}

export interface Academic {
  values: ValueMap;
  subjects: SubjectRow[];
  cgpa: string;
  grade: string;
  /** Overall result of the marksheet. */
  result: 'Pass' | 'Fail' | '';
  gradingName: string;
  /** Per-assignment percentages carried from the facts (for the "Each" threshold). */
  assignmentPcts?: number[] | undefined;
  /** The CGPA's scale (the grading scheme's scaleMax), printed as "8.5/10". */
  cgpaScale?: number;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
const round2 = (n: number): number => Math.round(n * 100) / 100;
const pct = (obtained: number, total: number): number => (total > 0 ? round1((obtained / total) * 100) : 0);

/** One cell per subject: the Latest sitting, or the Best percentage (rule.reattempt). */
export function pickCells(cells: readonly ExamCell[], reattempt: 'Best' | 'Latest'): ExamCell[] {
  const bySubject = new Map<string, ExamCell>();
  for (const cell of cells) {
    const cur = bySubject.get(cell.subjectKey);
    if (!cur) { bySubject.set(cell.subjectKey, cell); continue; }
    const better = reattempt === 'Best'
      ? pct(cell.obtained, cell.total) > pct(cur.obtained, cur.total)
      : cell.date > cur.date || (cell.date === cur.date && cell.order > cur.order);
    if (better) bySubject.set(cell.subjectKey, cell);
  }
  return [...bySubject.values()];
}

export function bandFor(percent: number, bands: readonly GradeBand[]): GradeBand {
  const lowest = [...bands].sort((a, b) => a.min - b.min)[0];
  return gradeFor(percent, bands) ?? lowest ?? { min: 0, max: 100, grade: 'F', points: 0 };
}

/** The overall grade: the highest band whose points do not exceed the CGPA. */
export function overallGrade(cgpa: number, bands: readonly GradeBand[]): string {
  const sorted = [...bands].sort((a, b) => b.points - a.points);
  return (sorted.find((b) => b.points <= cgpa) ?? sorted[sorted.length - 1])?.grade ?? '';
}

export function buildAcademic(
  facts: RawLearnerFacts,
  opts: { reattempt: 'Best' | 'Latest'; grading: GradingData; gradingName?: string; lessonWise?: { title: string } | null; credits?: ReadonlyMap<string, number> },
): Academic {
  const { grading } = opts;
  let cells = pickCells(facts.examCells, opts.reattempt);
  if (opts.lessonWise && cells.length > 0) {
    // Lesson-wise courses have one whole-course exam row.
    const obtained = cells.reduce((s, c) => s + c.obtained, 0);
    const total = cells.reduce((s, c) => s + c.total, 0);
    const date = cells.map((c) => c.date).sort().at(-1) ?? '';
    const status = cells.every((c) => c.status === 'pass') ? 'pass' : cells.some((c) => c.status === 'fail') ? 'fail' : 'marks_only';
    cells = [{ subjectKey: opts.lessonWise.title, code: '', title: opts.lessonWise.title, date, obtained, total, status, order: 0 }];
  }

  const values: ValueMap = {};
  if (cells.length > 0) {
    values.Exams = pct(cells.reduce((s, c) => s + c.obtained, 0), cells.reduce((s, c) => s + c.total, 0));
    for (const cell of cells) {
      const p = pct(cell.obtained, cell.total);
      if (cell.code) values[`Exams:${cell.code}`] = p;
      values[`Exams:${cell.title}`] = p;
      values[`Exams:${cell.title.toLowerCase()}`] = p;
      if (cell.code) values[`Exams:${cell.code.toLowerCase()}`] = p;
    }
  }
  values['Result published'] = facts.examsIncluded > 0 && facts.examsPublished === facts.examsIncluded;
  if (facts.assignmentsPct !== null) values.Assignments = facts.assignmentsPct;
  if (facts.attendancePct !== null) values.Attendance = facts.attendancePct;
  if (facts.progressPct !== null) values['Course progress'] = facts.progressPct;
  if (facts.feesCleared !== null) values['Fees cleared'] = facts.feesCleared;
  if (facts.admissionVerified !== null) values['Admission documents verified'] = facts.admissionVerified;

  const subjects: SubjectRow[] = cells.map((cell) => {
    const total = pct(cell.obtained, cell.total);
    const band = bandFor(total, grading.bands);
    const passed = cell.status === 'pass' || (cell.status === 'marks_only' && total >= grading.passMinimum);
    return {
      code: cell.code,
      title: cell.title,
      credits: opts.credits?.get(cell.subjectKey) ?? null,
      internal: null,
      theory: total,
      practical: null,
      total,
      points: band.points,
      grade: band.grade,
      result: passed ? 'Pass' : 'Fail',
      maxMarks: cell.total,
      obtained: cell.obtained,
    };
  });

  let cgpaNum = 0;
  if (subjects.length > 0) {
    const weighted = grading.cgpaMethod === 'credit_weighted' && subjects.every((s) => s.credits !== null && s.credits > 0);
    cgpaNum = weighted
      ? subjects.reduce((s, r) => s + r.points * (r.credits ?? 0), 0) / subjects.reduce((s, r) => s + (r.credits ?? 0), 0)
      : subjects.reduce((s, r) => s + r.points, 0) / subjects.length;
  }
  const failedSubject = subjects.some((s) => s.result === 'Fail');
  const overallPct = typeof values.Exams === 'number' ? values.Exams : 0;
  const result: Academic['result'] = subjects.length === 0
    ? ''
    : grading.passRule === 'overall'
      ? (overallPct >= grading.passMinimum ? 'Pass' : 'Fail')
      : (failedSubject ? 'Fail' : 'Pass');
  return {
    values,
    subjects,
    cgpa: subjects.length > 0 ? round2(cgpaNum).toFixed(2) : '',
    grade: subjects.length > 0 ? overallGrade(round2(cgpaNum), grading.bands) : '',
    result,
    gradingName: opts.gradingName ?? DEFAULT_GRADING_NAME,
    assignmentPcts: facts.assignmentPcts,
    cgpaScale: grading.scaleMax,
  };
}

// ── Issue gate (spec §3 "Issue gate") ────────────────────────────────────────
export interface GateEnrolment {
  enrolId: number;
  status: EligibilityStatus | 'Out of scope' | 'Missing';
  /** Document types already issued for the enrolment (any version, any status). */
  existingTypes: readonly string[];
}

export const ISSUE_ERRORS = {
  none: 'Select at least one learner.',
  duplicate: 'Each learner can be selected once.',
  types: 'Choose at least one document type to issue.',
  type: 'Only Certificate, Marksheet and Provisional Certificate can be issued.',
  scope: 'TTII credentials are issued only when the learner\u2019s certificate combination includes TTII.',
  notReady: 'Every learner must be Ready and free of holds.',
} as const;

/** The refusal for an issue call, or null when it may proceed. */
export function issueGateError(enrolIds: readonly number[], types: readonly string[], found: ReadonlyMap<number, GateEnrolment>): string | null {
  if (enrolIds.length === 0) return ISSUE_ERRORS.none;
  if (new Set(enrolIds).size !== enrolIds.length) return ISSUE_ERRORS.duplicate;
  if (types.length === 0) return ISSUE_ERRORS.types;
  if (new Set(types).size !== types.length || types.some((t) => !(ISSUABLE_DOC_TYPES as readonly string[]).includes(t))) return ISSUE_ERRORS.type;
  for (const id of enrolIds) {
    const e = found.get(id);
    if (!e || e.status === 'Missing') return 'Learner not found.';
    if (e.status === 'Out of scope') return ISSUE_ERRORS.scope;
    if (e.status !== 'Ready') return ISSUE_ERRORS.notReady;
    const clash = types.find((t) => e.existingTypes.includes(t));
    if (clash) return `A ${DOC_TYPE_LABEL[clash as DocType].toLowerCase()} already exists. Use Correction for a new version.`;
  }
  return null;
}

/** Issued = a valid certificate or provisional certificate exists (a marksheet alone leaves the learner Ready — spec quirk 9). */
export function isIssuedByDocs(docs: ReadonlyArray<{ docType: string; status: string }>): boolean {
  return docs.some((d) => d.status === 'valid' && (d.docType === 'certificate' || d.docType === 'provisional'));
}

/** Whole days from a YYYY-MM-DD date to today (>= 0). */
export function daysSince(ymdDate: string, today: string): number {
  if (!ymdDate) return 0;
  const [y1, m1, d1] = ymdDate.split('-').map(Number);
  const [y2, m2, d2] = today.split('-').map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return 0;
  return Math.max(0, Math.floor((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000));
}
