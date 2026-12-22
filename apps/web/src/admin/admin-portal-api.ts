import { ApiError, type LegacyApiClient, type QueryValue } from '@ttii/frontend-core';
import type {
  BatchDetail as CredBatchDetail, CredResult as CredDeliveryResult, DashboardData as CredDashboardData, DeliveryOverview as CredDeliveryOverview,
  NoticeFeed as CredNoticeFeed, ReportData as CredReportData, ScansOverview as CredScansOverview,
} from './pages/credentials/credential-delivery-model.js';
import { isImportedLiveSessionPlatform } from '@ttii/shared-types';
import type { CredResult, CredentialPermissions, EligibilityDetail, IssueReadinessRow, IssueResult, IssuedDetail, IssuedRow, ReadyList } from './pages/credentials/credential-issue-types.js';

interface LegacyEnvelope<T> {
  data?: T;
  message?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

/** A numeric or string id as text; '' for anything else. */
function idText(value: unknown): string {
  return typeof value === 'number' || typeof value === 'string' ? String(value) : '';
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  // Numeric IDs come straight from Prisma as `number`; without this coercion
  // every {id, title} pair we map for the Course dropdown ends up with
  // value="", making selection a no-op.
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    return String(value);
  }
  return '';
}

function asNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'bigint') {
    return Number(value);
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return 0;
}

// Legacy routes answer booleans as 1/0/'1' at least as often as true/false.
function asFlag(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

function toRecords(value: unknown): Record<string, unknown>[] {
  return asArray(value)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is Record<string, unknown> => entry !== null);
}

function firstRecord(value: unknown): Record<string, unknown> | null {
  const rows = toRecords(value);
  return rows[0] ?? null;
}

function dateOnly(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dayOffset(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return dateOnly(date);
}

export interface AdminDashboardSnapshot {
  windowLabel: string;
  applicationsTotal: number;
  pendingApplications: number;
  rejectedApplications: number;
  studentsTotal: number;
  centresTotal: number;
  cohortsTotal: number;
  liveClassesTotal: number;
  recentApplications: Record<string, unknown>[];
  latestCentres: Record<string, unknown>[];
  latestLiveClasses: Record<string, unknown>[];
}

export interface AdminApplicationsSnapshot {
  items: Record<string, unknown>[];
  rejectedCount: number;
  pendingCount: number;
  courses: { id: string; title: string }[];
  centres: { id: string; centre_name: string }[];
}

export interface AdminAssessmentSnapshot {
  upcomingExams: Record<string, unknown>[];
  expiredExams: Record<string, unknown>[];
  currentAssignments: Record<string, unknown>[];
  upcomingAssignments: Record<string, unknown>[];
  completedAssignments: Record<string, unknown>[];
}

export interface AdminSettingsSnapshot {
  systemSettings: Record<string, unknown>[];
  frontendSettings: Record<string, unknown>[];
  appVersion: Record<string, unknown>;
}

export interface AddAdminCentreInput {
  centreName: string;
  contactPerson: string;
  countryCode: string;
  phone: string;
  email: string;
  address: string;
  registrationDate: string;
  expiryDate: string;
  image?: string | undefined;
}

export interface AssignCentrePlanInput {
  centreId: string;
  courseId: string;
  assignedAmount: number;
  startDate: string;
  endDate: string;
}

export interface AddAdminResourceFileInput {
  folderId: string;
  centreId?: string;
  name: string;
  type: string;
  size: number;
  path: string;
}

export interface AddAdminLiveClassInput {
  cohortId: string;
  zoomId: string;
  password: string;
  entries: Array<{
    sessionId: string;
    title: string;
    date: string;
    fromTime: string;
    toTime: string;
    isRepetitive?: number;
    repeatDates?: string[];
  }>;
  platform?: 'teams' | 'zoom' | 'manual' | 'other';
  teamsHostEmail?: string;
  manualJoinUrl?: string;
}

export interface TeamsMeetingHost {
  id: number;
  teams_email: string;
  display_name: string | null;
  is_active: number;
  policy_verified_at: string | null;
  last_error: string | null;
}

export interface ExportAdminReportInput {
  type: 'summary' | 'live_report';
  fromDate?: string;
  toDate?: string;
  liveId?: string;
  date?: string;
}

// ─── Phase 2: Exam & Assessment Types ─────────────────────────────────────

export interface AdminExamListSnapshot {
  exams: Record<string, unknown>[];
  summary: { total: number; upcoming: number; expired: number; practice: number };
}

export interface AdminExamEvaluationSnapshot {
  exams: Record<string, unknown>[];
  pendingEvaluations: Record<string, unknown>[];
}

export interface AddExamInput {
  title: string;
  description?: string;
  mark?: number;
  duration?: string;
  fromDate?: string;
  toDate?: string;
  fromTime?: string;
  toTime?: string;
  courseId: string;
  subjectId?: string;
  lessonId?: string;
  batchId?: string;
  free?: string;
  publishResult?: number;
  isPractice?: number;
  questionIds?: string[];
}

export interface AddQuestionInput {
  courseId: string;
  subjectId?: string;
  lessonId?: string;
  qType?: number;
  title: string;
  options?: string;
  correctAnswers?: string;
  numberOfOptions?: number;
  hint?: string;
  solution?: string;
}

export interface AddAssignmentInput {
  title: string;
  description?: string;
  totalMarks?: number;
  addedDate?: string;
  dueDate?: string;
  fromTime?: string;
  toTime?: string;
  instructions?: string;
  file?: string;
  courseId: string;
  cohortId?: string;
}

export interface AddEntranceExamInput {
  title: string;
  description?: string;
  totalMarks?: number;
  duration?: string;
  examDate?: string;
  fromTime?: string;
  toTime?: string;
  courseId: string;
  status?: string;
  questionIds?: string;
}

// ─── Phase 3: Operations & People Types ───────────────────────────────────

export interface AddAdminCohortInput {
  title: string;
  cohortCode?: string;
  courseId: string;
  subjectId: string;
  centreId: string;
  instructorId: string;
  startDate: string;
  endDate: string;
  languageId?: string;
  offeringIds?: string[];
  /**
   * Every program this cohort serves (Naji 2026-08-19). `courseId` remains the
   * PRIMARY course — the server keeps storing it on cohorts.course_id for the
   * many readers that still use it.
   */
  courseIds?: string[];
}

export interface AdminPaymentStatusSnapshot {
  counts: Record<string, number>;
  installments: Record<string, unknown>[];
}

// ── Ainvox call history (admin-only) ──────────────────────────────
export interface AdminCallLog {
  uuid: string;
  direction: string | null;
  phoneNumber: string | null;
  virtualNumber: string | null;
  status: string | null;
  durationSeconds: number | null;
  recordingUrl: string | null;
  startedAt: string | null;
  answeredAt: string | null;
  endedAt: string | null;
  hangupCause: string | null;
  cost: number | null;
}

export interface AdminCallLogPage {
  pageNumber: number;
  perPage: number;
  totalRows: number | null;
  data: AdminCallLog[];
}

/* ── Link Existing Recorded Session (TTII 2026-08-11) ────────────────────
   A new cohort studying the same subject reuses last term's recordings
   instead of the trainer re-recording them. `live_class` has NO subject_id,
   so the server reaches the history subject-first via cohorts.subject_id.

   `source` exists because there are TWO recording stores and they are
   deliberately NOT consolidated: Teams meetings sync to DO Spaces
   (recording_url) while legacy course videos live on Vimeo (video_url).
   Filtering on recording_url alone would show ZERO importable sessions for
   Communicative English, whose 59 recorded sessions are all video_url. */
export type AdminRecordedSessionSource = 'teams' | 'video';

/**
 * The `platform` value the API writes on a live_class row created by an import.
 *
 * The value now lives in @ttii/shared-types and is re-exported here so existing
 * admin imports keep working. It first shipped declared once per tier and the
 * two drifted immediately: the API wrote 'recorded' while ViewCohortPage tested
 * for 'imported' (on `platform` OR `live_type`, an Int the import never sets),
 * matched neither, and so never rendered the "Linked" badge — an imported
 * session looked exactly like one the cohort had actually run.
 *
 * The value is load-bearing on the server, so do not "fix" it by changing it.
 * jobs/teams-artifacts-sync and content/certificate-service both select
 * platform='teams'; a copy that kept the source's platform would be re-swept
 * against a Graph meeting it does not own AND counted in the certificate
 * attendance denominator, dropping every learner in the new cohort to a
 * fraction of their real attendance.
 */
export { IMPORTED_LIVE_SESSION_PLATFORM } from '@ttii/shared-types';

/** True for a live_class row that came from "Link Existing Recorded Session"
 *  rather than from a class this cohort actually ran. */
export function isImportedLiveSession(session: Record<string, unknown>): boolean {
  return isImportedLiveSessionPlatform(asString(session.platform));
}

/**
 * A `video_url` that is safe to hand straight to window.open, or '' if it is
 * not. Legacy rows hold anything — a bare path, a note, a Vimeo id — and
 * window.open resolves a non-absolute string RELATIVE to the current origin, so
 * the admin gets navigated off admin.teachersindia.in to a 404 instead of being
 * told the recording is not available. The signed-URL route that used to serve
 * these validated the scheme server-side; opening the link directly moves that
 * check here.
 */
export function externalRecordingUrl(value: unknown): string {
  const raw = asString(value);
  return /^https?:\/\//i.test(raw) ? raw : '';
}

export interface AdminRecordedSession {
  id: number;
  title: string;
  /** 'YYYY-MM-DD' (or ISO). '' when the source row has a NULL date. */
  date: string;
  /** 'HH:MM' IST wall clock, normalised off the @db.Time epoch string. */
  fromTime: string;
  toTime: string;
  /** Cohort the recording was originally made for — the "borrowed from" hint. */
  cohortTitle: string;
  source: AdminRecordedSessionSource;
  alreadyImported: boolean;
}

export interface AdminRecordedSessionMonth {
  year: number;
  /** 1-12. 0 when the server could not bucket the rows (NULL dates). */
  month: number;
  label: string;
  sessionCount: number;
  alreadyImported: boolean;
  sessions: AdminRecordedSession[];
}

export interface AdminRecordedSessionHistory {
  /** '' means the cohort has NO subject set — a different empty state from
      "subject set but nothing recorded yet", and a different fix. */
  subjectId: string;
  subjectTitle: string;
  /** What the server left OUT of `months`, in its own words — e.g. "3 recorded
      session(s) are not listed because they have no date on record". '' when
      there is nothing to say. Without it the admin sees a month list that is
      quietly short and no reason why. */
  notice: string;
  months: AdminRecordedSessionMonth[];
}

export interface AdminRecordedSessionImportResult {
  imported: number;
  skipped: number;
  message: string;
}

const RECORDED_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

function recordedMonthLabel(year: number, month: number): string {
  const name = month >= 1 && month <= 12 ? RECORDED_MONTH_NAMES[month - 1] : undefined;
  if (!name || year <= 0) return 'Undated sessions';
  return `${name} ${year}`;
}

// MariaDB TIME arrives from Prisma as "1970-01-01T19:00:00.000Z" — the UTC
// portion IS the stored IST wall clock, so it is read straight off the string
// and never re-parsed in the (UTC) process timezone.
function toClockTime(value: unknown): string {
  const raw = asString(value);
  if (raw === '') return '';
  const iso = raw.match(/T(\d{2}:\d{2})/);
  if (iso && iso[1]) return iso[1];
  const plain = raw.match(/^(\d{2}:\d{2})/);
  if (plain && plain[1]) return plain[1];
  return '';
}

function toRecordedSession(raw: Record<string, unknown>): AdminRecordedSession | null {
  const id = asNumber(raw.id);
  // A row without a usable id can never be imported — drop it rather than
  // render a checkbox that would POST id 0.
  if (id <= 0) return null;
  return {
    id,
    title: asString(raw.title),
    date: asString(raw.date),
    fromTime: toClockTime(raw.from_time ?? raw.fromTime),
    toTime: toClockTime(raw.to_time ?? raw.toTime),
    cohortTitle: asString(raw.cohort_title),
    source: asString(raw.source).toLowerCase() === 'teams' ? 'teams' : 'video',
    alreadyImported: asFlag(raw.already_imported),
  };
}

function toRecordedSessionMonth(raw: Record<string, unknown>): AdminRecordedSessionMonth {
  const sessions = toRecords(raw.sessions)
    .map((entry) => toRecordedSession(entry))
    .filter((entry): entry is AdminRecordedSession => entry !== null);
  const year = asNumber(raw.year);
  const month = asNumber(raw.month);
  // Count the rows the admin can actually act on: a header reading
  // "18 recorded" above 17 checkboxes is worse than a slightly stale count.
  const sessionCount = sessions.length > 0 ? sessions.length : asNumber(raw.session_count);
  const alreadyImported = sessions.length > 0
    ? sessions.every((entry) => entry.alreadyImported)
    : asFlag(raw.already_imported);
  return {
    year,
    month,
    label: asString(raw.label) || recordedMonthLabel(year, month),
    sessionCount,
    alreadyImported,
    sessions,
  };
}

/* The envelope `message` is the ONLY channel the server has for rows it
   deliberately did not list, and dropping it (the first cut did) makes that
   deliberate reporting invisible. 'success' is the envelope's no-op sentinel,
   never a sentence meant for a human. */
function recordedSessionNotice(message: unknown): string {
  const text = asString(message);
  return text.toLowerCase() === 'success' ? '' : text;
}

function toRecordedSessionHistory(raw: unknown, message: unknown): AdminRecordedSessionHistory {
  const notice = recordedSessionNotice(message);
  const record = asRecord(raw);
  if (!record) return { subjectId: '', subjectTitle: '', notice, months: [] };
  return {
    subjectId: asString(record.subject_id),
    subjectTitle: asString(record.subject_title),
    notice,
    months: toRecords(record.months).map((entry) => toRecordedSessionMonth(entry)),
  };
}

/** A Centres v2 write: ok=false is a refusal (data.errors holds field errors). */
export interface CentreWriteResult {
  ok: boolean;
  message: string;
  data: Record<string, unknown>;
}

export class AdminPortalApi {
  private readonly apiClient: LegacyApiClient;

  constructor(apiClient: LegacyApiClient) {
    this.apiClient = apiClient;
  }

  private async get<T>(path: string, authToken: string, query?: Record<string, QueryValue>): Promise<T> {
    return this.apiClient.request<T>({
      method: 'GET',
      path,
      authToken,
      ...(query ? { query } : {}),
    });
  }

  private async post<T>(
    path: string,
    authToken: string,
    body?: Record<string, unknown>,
    query?: Record<string, QueryValue>,
  ): Promise<T> {
    return this.apiClient.request<T>({
      method: 'POST',
      path,
      authToken,
      ...(body ? { body } : {}),
      ...(query ? { query } : {}),
    });
  }

  async loadApplications(
    authToken: string,
    input: {
      fromDate?: string;
      toDate?: string;
      listBy?: string;
      courseId?: string;
      pipelineRoleId?: string;
      centreId?: string;
      search?: string;
      status?: string;
    } = {},
  ): Promise<AdminApplicationsSnapshot> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/applications/index', authToken, {
      ...(input.fromDate ? { from_date: input.fromDate } : {}),
      ...(input.toDate ? { to_date: input.toDate } : {}),
      ...(input.listBy ? { list_by: input.listBy } : {}),
      ...(input.courseId ? { course: input.courseId } : {}),
      ...(input.pipelineRoleId ? { filter_pipeline: input.pipelineRoleId } : {}),
      ...(input.centreId ? { centre_id: input.centreId } : {}),
      ...(input.search ? { search: input.search } : {}),
      ...(input.status ? { status: input.status } : {}),
    });

    const data = asRecord(payload.data) ?? {};

    return {
      items: toRecords(data.students),
      rejectedCount: asNumber(data.rejected_count),
      pendingCount: asNumber(data.pending_count),
      courses: toRecords(data.courses).map(c => ({ id: asString(c.id), title: asString(c.title) })),
      centres: toRecords(data.centres).map(c => ({ id: asString(c.id), centre_name: asString(c.centre_name) })),
    };
  }

  async loadStudents(
    authToken: string,
    filters: { courseId?: string; centreId?: string; batchId?: string; search?: string; status?: string } = {},
  ): Promise<Record<string, unknown>[]> {
    const params: Record<string, QueryValue> = {};
    if (filters.courseId) params.course_id = filters.courseId;
    if (filters.centreId) params.centre_id = filters.centreId;
    if (filters.batchId) params.batch_id = filters.batchId;
    if (filters.search) params.search = filters.search;
    if (filters.status) params.status = filters.status;

    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/students/index', authToken, params);
    return toRecords(payload.data);
  }

  // TTII 2026-10-12 — Students list in Naji's design: Gender / City / Offering
  // / Owner / Joined per student (read-only side-car to /admin/students/index).
  async loadStudentDirectoryExtras(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/students/directory_extras', authToken);
    return toRecords(payload.data);
  }

  async loadCentres(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/centres/index', authToken);
    return toRecords(payload.data);
  }

  async addCentre(authToken: string, input: AddAdminCentreInput): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/centres/add', authToken, {
      centre_name: input.centreName,
      contact_person: input.contactPerson,
      code: input.countryCode,
      phone: input.phone,
      email: input.email,
      address: input.address,
      date_of_registration: input.registrationDate,
      date_of_expiry: input.expiryDate,
      image: input.image,
    });
  }

  async assignCentrePlan(authToken: string, input: AssignCentrePlanInput): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/centres/save_assign_plan', authToken, {
      centre_id: input.centreId,
      course_id: input.courseId,
      assigned_amount: input.assignedAmount,
      start_date: input.startDate,
      end_date: input.endDate,
    });
  }

  async loadPipelineUsers(authToken: string, roleId: number): Promise<Record<string, unknown>[]> {
    const payload = await this.get<unknown[]>('/admin/applications/get_pipeline_users', authToken, {
      role_id: roleId,
    });

    return toRecords(payload);
  }

  async convertApplication(authToken: string, applicationId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/convert', authToken, {
      application_id: applicationId,
    });
  }

  async loadCourses(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/course/all_course', authToken);
    return toRecords(payload.data);
  }

  async loadSubjects(authToken: string, courseId: string): Promise<Record<string, unknown>[]> {
    if (!courseId) {
      return [];
    }

    const payload = await this.get<LegacyEnvelope<unknown[]>>('/course/get_subjects', authToken, {
      course_id: courseId,
    });

    return toRecords(payload.data);
  }

  async loadLessons(authToken: string, subjectId: string): Promise<Record<string, unknown>[]> {
    if (!subjectId) {
      return [];
    }

    const payload = await this.get<LegacyEnvelope<unknown[]>>('/course/get_lessons', authToken, {
      subject_id: subjectId,
    });

    return toRecords(payload.data);
  }

  async loadResources(authToken: string, folderId = '', centreId = ''): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/resources/index', authToken, {
      ...(folderId ? { folder_id: folderId } : {}),
      ...(centreId ? { centre_id: centreId } : {}),
    });

    return asRecord(payload.data) ?? {};
  }

  async addResourceFolder(
    authToken: string,
    parentId: string,
    name: string,
    centreId?: string,
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/resources/add_folder', authToken, {
      parent_id: parentId,
      name,
      ...(centreId ? { centre_id: centreId } : {}),
    });
  }

  async addResourceFile(authToken: string, input: AddAdminResourceFileInput): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/resources/add_file', authToken, {
      folder_id: input.folderId,
      ...(input.centreId ? { centre_id: input.centreId } : {}),
      name: input.name,
      type: input.type,
      size: input.size,
      path: input.path,
    });
  }

  async loadLiveClasses(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/live_class/index', authToken);
    return toRecords(payload.data);
  }

  async addLiveClass(authToken: string, input: AddAdminLiveClassInput): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/live_class/add', authToken, {
      cohort_id: input.cohortId,
      zoom_id: input.zoomId,
      password: input.password,
      entries: input.entries.map((entry) => ({
        session_id: entry.sessionId,
        title: entry.title,
        date: entry.date,
        fromTime: entry.fromTime,
        toTime: entry.toTime,
        is_repetitive: entry.isRepetitive ?? 0,
        repeat_dates: entry.repeatDates ?? [],
      })),
      platform: input.platform,
      teams_host_email: input.teamsHostEmail,
      manual_join_url: input.manualJoinUrl,
    });
  }

  // ── Teams meeting hosts (allowlist) ──────────────────────────────
  async listTeamsMeetingHosts(authToken: string): Promise<TeamsMeetingHost[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/teams_meeting_hosts/index', authToken);
    return toRecords(payload.data) as unknown as TeamsMeetingHost[];
  }

  async addTeamsMeetingHost(
    authToken: string,
    input: { teamsEmail: string; displayName?: string; userId?: string; isActive?: boolean },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/teams_meeting_hosts/add', authToken, {
      teams_email: input.teamsEmail,
      display_name: input.displayName,
      user_id: input.userId,
      is_active: input.isActive !== false,
    });
  }

  async editTeamsMeetingHost(
    authToken: string,
    id: string,
    input: { displayName?: string; isActive?: boolean },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/teams_meeting_hosts/edit', authToken, {
      id,
      display_name: input.displayName,
      is_active: input.isActive,
    });
  }

  async deleteTeamsMeetingHost(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/teams_meeting_hosts/delete', authToken, { id });
  }

  async testTeamsMeetingHost(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/teams_meeting_hosts/test', authToken, { id });
  }

  async loadAssessments(
    authToken: string,
    input: {
      courseId?: string;
      subjectId?: string;
      lessonId?: string;
      cohortId?: string;
    } = {},
  ): Promise<AdminAssessmentSnapshot> {
    const [examsPayload, assignmentsPayload] = await Promise.all([
      this.get<LegacyEnvelope<Record<string, unknown>>>('/exams/index', authToken, {
        ...(input.courseId ? { course_id: input.courseId } : {}),
        ...(input.subjectId ? { subject_id: input.subjectId } : {}),
        ...(input.lessonId ? { lesson_id: input.lessonId } : {}),
      }),
      this.get<LegacyEnvelope<Record<string, unknown>>>('/assignment/index', authToken, {
        ...(input.subjectId ? { subject_id: input.subjectId } : {}),
        ...(input.cohortId ? { cohort_id: input.cohortId } : {}),
      }),
    ]);

    const examsData = asRecord(examsPayload.data) ?? {};
    const assignmentsData = asRecord(assignmentsPayload.data) ?? {};

    return {
      upcomingExams: toRecords(examsData.upcoming_exams),
      expiredExams: toRecords(examsData.expired_exams),
      currentAssignments: toRecords(assignmentsData.current),
      upcomingAssignments: toRecords(assignmentsData.upcoming),
      completedAssignments: toRecords(assignmentsData.completed),
    };
  }

  async loadReports(
    authToken: string,
    input: {
      fromDate?: string;
      toDate?: string;
    } = {},
  ): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/reports/index', authToken, {
      ...(input.fromDate ? { from_date: input.fromDate } : {}),
      ...(input.toDate ? { to_date: input.toDate } : {}),
    });

    return asRecord(payload.data) ?? {};
  }

  async exportReport(authToken: string, input: ExportAdminReportInput): Promise<{ filename: string; csv: string }> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/reports/export', authToken, {
      type: input.type,
      ...(input.fromDate ? { from_date: input.fromDate } : {}),
      ...(input.toDate ? { to_date: input.toDate } : {}),
      ...(input.liveId ? { live_id: input.liveId } : {}),
      ...(input.date ? { date: input.date } : {}),
    });

    const data = asRecord(payload.data) ?? {};

    return {
      filename: asString(data.filename) || (input.type === 'live_report' ? 'live-report.csv' : 'admin-operations-summary.csv'),
      csv: asString(data.csv),
    };
  }

  async loadLiveReport(authToken: string, liveId = '', joinDate = ''): Promise<{
    lives: Record<string, unknown>[];
    listItems: Record<string, unknown>[];
  }> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/live_report/index', authToken, {
      ...(liveId ? { live_id: liveId } : {}),
      ...(joinDate.trim() !== '' ? { date: joinDate } : {}),
    });

    const data = asRecord(payload.data) ?? {};

    return {
      lives: toRecords(data.lives),
      listItems: toRecords(data.list_items),
    };
  }

  async loadGlobalCalendar(
    authToken: string,
    fromDate = dayOffset(-7),
    toDate = dayOffset(14),
  ): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/global_calender/index', authToken, {
      from_date: fromDate,
      to_date: toDate,
    });

    return toRecords(payload.data);
  }

  async loadSettings(authToken: string): Promise<AdminSettingsSnapshot> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/settings/system_settings', authToken);
    const data = asRecord(payload.data) ?? {};

    return {
      systemSettings: toRecords(data.system_settings),
      frontendSettings: toRecords(data.frontend_settings),
      appVersion: asRecord(data.app_version) ?? {},
    };
  }

  async updateSystemSettings(authToken: string, system: Record<string, string>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/settings/system_settings', authToken, {
      system,
    });
  }

  async updateWebsiteSettings(authToken: string, frontend: Record<string, string>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/settings/website_settings', authToken, {
      frontend,
    });
  }

  async updateAppVersion(
    authToken: string,
    input: {
      appVersion: string;
      appVersionIos: string;
    },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/settings/edit_app_version', authToken, {
      app_version: input.appVersion,
      app_version_ios: input.appVersionIos,
    });
  }

  async loadDashboard(authToken: string): Promise<AdminDashboardSnapshot> {
    const [reportSummary, applications, centres, students, liveClasses] = await Promise.all([
      this.loadReports(authToken, {
        fromDate: dayOffset(-30),
        toDate: dayOffset(0),
      }),
      this.loadApplications(authToken),
      this.loadCentres(authToken),
      this.loadStudents(authToken),
      this.loadLiveClasses(authToken),
    ]);

    const reportWindow = asRecord(reportSummary.report_window) ?? {};

    const pendingApplications = applications.items.filter((entry) => asString(entry.status).toLowerCase() === 'pending').length;

    return {
      windowLabel: `${asString(reportWindow.fromDate)} to ${asString(reportWindow.toDate)}`,
      applicationsTotal: asNumber(reportSummary.applications_total) || applications.items.length,
      pendingApplications,
      rejectedApplications: asNumber(reportSummary.applications_rejected) || applications.rejectedCount,
      studentsTotal: asNumber(reportSummary.students_total) || students.length,
      centresTotal: asNumber(reportSummary.centres_total) || centres.length,
      cohortsTotal: asNumber(reportSummary.cohorts_total),
      liveClassesTotal: asNumber(reportSummary.live_classes_total) || liveClasses.length,
      recentApplications: applications.items.slice(0, 5),
      latestCentres: centres.slice(0, 5),
      latestLiveClasses: liveClasses.slice(0, 5),
    };
  }

  static asNumber(value: unknown): number {
    return asNumber(value);
  }

  static asString(value: unknown): string {
    return asString(value);
  }

  static firstCourseId(rows: Record<string, unknown>[]): string {
    return asString(firstRecord(rows)?.id);
  }

  static firstSubjectId(rows: Record<string, unknown>[]): string {
    return asString(firstRecord(rows)?.id);
  }

  static firstLiveId(rows: Record<string, unknown>[]): string {
    return asString(firstRecord(rows)?.id) || asString(firstRecord(rows)?.live_id);
  }

  // ─── Phase 1: Admin Dashboard (dedicated endpoint) ────────────────────────

  async loadAdminDashboard(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/dashboard/index', authToken);
    return asRecord(payload.data) ?? {};
  }

  // ─── Phase 1: Batches (Intake) ────────────────────────────────────────────

  async loadBatches(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/batch/index', authToken);
    return toRecords(payload.data);
  }

  async addBatch(
    authToken: string,
    input: { title: string; description?: string; status?: string },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/batch/add', authToken, input);
  }

  async editBatch(
    authToken: string,
    input: { id: string; title: string; description?: string; status?: string },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/batch/edit', authToken, input);
  }

  async deleteBatch(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/batch/delete', authToken, { id });
  }

  // ─── Phase 1: Payments ────────────────────────────────────────────────────

  async loadPayments(
    authToken: string,
    input: { fromDate?: string; toDate?: string; courseId?: string } = {},
  ): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/payments/index', authToken, {
      ...(input.fromDate ? { from_date: input.fromDate } : {}),
      ...(input.toDate ? { to_date: input.toDate } : {}),
      ...(input.courseId ? { course_id: input.courseId } : {}),
    });

    return toRecords(payload.data);
  }

  // ─── Phase 1: Admin Cohorts ───────────────────────────────────────────────

  async loadAdminCohorts(
    authToken: string,
    input: {
      courseId?: string;
      subjectId?: string;
      centreId?: string;
      status?: string;
      languageId?: string;
      instructorId?: string;
      cohortMonth?: string;
    } = {},
  ): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/centres/cohorts', authToken, {
      ...(input.courseId ? { course_id: input.courseId } : {}),
      ...(input.subjectId ? { subject_id: input.subjectId } : {}),
      ...(input.centreId ? { centre_id: input.centreId } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.languageId ? { language_id: input.languageId } : {}),
      ...(input.instructorId ? { instructor_id: input.instructorId } : {}),
      ...(input.cohortMonth ? { cohort_month: input.cohortMonth } : {}),
    });

    return toRecords(payload.data);
  }

  async deleteCohort(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/cohorts/delete', authToken, { id });
  }

  // ─── Cohort Detail Mutations ─────────────────────────────────────────
  async addCohortLearners(authToken: string, cohortId: string, studentIds: string[]): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/cohorts/add_learners', authToken, {
      cohort_id: cohortId,
      student_ids: studentIds,
    });
  }

  async removeCohortLearner(authToken: string, cohortId: string, studentId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/cohorts/remove_learner', authToken, {
      cohort_id: cohortId,
      student_id: studentId,
    });
  }

  async loadAvailableLearners(authToken: string, cohortId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/cohorts/available_learners', authToken, {
      cohort_id: cohortId,
    });
    return toRecords(payload.data);
  }

  async addCohortLiveSession(
    authToken: string,
    cohortId: string,
    input: {
      sessionId: string;
      title: string;
      date: string;
      fromTime: string;
      toTime: string;
      zoomId?: string;
      password?: string;
      isRepetitive?: boolean;
      repeatDates?: string[];
      platform?: 'teams' | 'zoom' | 'manual' | 'other';
      teamsHostEmail?: string;
      manualJoinUrl?: string;
    },
  ): Promise<Record<string, unknown>> {
    // Route through the real /admin/live_class/add endpoint (the
    // /admin/cohorts/add_live_session endpoint was never implemented
    // on the backend). Payload shape matches AddLiveClassInput.
    return this.post<Record<string, unknown>>('/admin/live_class/add', authToken, {
      cohort_id: cohortId,
      zoom_id: input.zoomId ?? '',
      password: input.password ?? '',
      entries: [{
        session_id: input.sessionId,
        title: input.title,
        date: input.date,
        fromTime: input.fromTime,
        toTime: input.toTime,
        is_repetitive: input.isRepetitive ? 1 : 0,
        repeat_dates: input.repeatDates ?? [],
      }],
      platform: input.platform,
      teams_host_email: input.teamsHostEmail,
      manual_join_url: input.manualJoinUrl,
    });
  }

  // Bulk creation — used by the Multiple Sessions schedule builder. Backend
  // already loops over `entries`, so we just pass them all in a single POST.
  async addCohortLiveSessionsBulk(
    authToken: string,
    cohortId: string,
    input: {
      platform?: 'teams' | 'zoom' | 'manual' | 'other';
      teamsHostEmail?: string;
      manualJoinUrl?: string;
      zoomId?: string;
      password?: string;
      entries: Array<{
        sessionId: string;
        title: string;
        date: string;
        fromTime: string;
        toTime: string;
        isRepetitive?: boolean;
        repeatDates?: string[];
      }>;
    },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/live_class/add', authToken, {
      cohort_id: cohortId,
      zoom_id: input.zoomId ?? '',
      password: input.password ?? '',
      entries: input.entries.map((e) => ({
        session_id: e.sessionId,
        title: e.title,
        date: e.date,
        fromTime: e.fromTime,
        toTime: e.toTime,
        is_repetitive: e.isRepetitive ? 1 : 0,
        repeat_dates: e.repeatDates ?? [],
      })),
      platform: input.platform,
      teams_host_email: input.teamsHostEmail,
      manual_join_url: input.manualJoinUrl,
    });
  }

  /**
   * Past recorded sessions for the SUBJECT this cohort teaches, grouped by
   * year + month with a per-month count (TTII 2026-08-11 — "Link Existing
   * Recorded Session"). Grouping is done server-side so the IST/UTC month
   * boundary is decided once, next to the data: a class on the 1st at 00:30
   * IST must not fall into the previous month.
   */
  async listCohortRecordedSessions(authToken: string, cohortId: string): Promise<AdminRecordedSessionHistory> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/cohort/recorded-sessions', authToken, {
      cohort_id: cohortId,
    });
    // `payload.message` too, not just `payload.data` — see AdminRecordedSessionHistory.notice.
    return toRecordedSessionHistory(payload.data, payload.message);
  }

  /**
   * Copies the RECORDING REFERENCE of the given sessions onto this cohort as
   * new live_class rows. Media is never moved or re-uploaded and the source
   * rows are never mutated — the original cohort keeps its sessions exactly
   * as they are. No Teams meeting is created (there is nothing to join).
   * Idempotent: sessions already imported come back in `skipped`, so pressing
   * the button twice is safe.
   */
  async importCohortRecordedSessions(
    authToken: string,
    cohortId: string,
    sessionIds: number[],
  ): Promise<AdminRecordedSessionImportResult> {
    const payload = await this.post<LegacyEnvelope<Record<string, unknown>>>(
      '/admin/cohort/recorded-sessions/import',
      authToken,
      { cohort_id: cohortId, session_ids: sessionIds },
    );
    const data = asRecord(payload.data);
    return {
      imported: asNumber(data?.imported),
      skipped: asNumber(data?.skipped),
      message: asString(data?.message) || asString(payload.message),
    };
  }

  async deleteCohortLiveSession(authToken: string, sessionId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/cohorts/delete_live_session', authToken, { id: sessionId });
  }

  async updateLiveSessionRecording(authToken: string, sessionId: string, vimeoLink: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/cohorts/update_recording', authToken, {
      session_id: sessionId,
      vimeo_link: vimeoLink,
    });
  }

  async addCohortAssignment(
    authToken: string,
    cohortId: string,
    input: {
      title: string;
      courseId?: string;
      description?: string;
      totalMarks?: string;
      dueDate: string;
      fromTime?: string;
      dueTime?: string;
      attachment?: string;
      instructions?: string;
    },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/cohorts/add_assignment', authToken, {
      cohort_id: cohortId,
      title: input.title,
      ...(input.courseId ? { course_id: input.courseId } : {}),
      ...(input.description ? { description: input.description } : {}),
      ...(input.totalMarks ? { total_marks: input.totalMarks } : {}),
      due_date: input.dueDate,
      ...(input.fromTime ? { from_time: input.fromTime } : {}),
      ...(input.dueTime ? { due_time: input.dueTime } : {}),
      ...(input.attachment ? { attachment: input.attachment } : {}),
      ...(input.instructions ? { instructions: input.instructions } : {}),
    });
  }

  async editCohortAssignment(authToken: string, assignmentId: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/cohorts/edit_assignment', authToken, { id: assignmentId, ...input });
  }

  async loadCohortAssignmentSubmissions(authToken: string, assignmentId: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/cohorts/assignment_submissions', authToken, {
      assignment_id: assignmentId,
    });
    return (payload.data as Record<string, unknown>) ?? {};
  }

  async gradeAssignmentSubmission(
    authToken: string,
    submissionId: string,
    marks: string,
    remarks: string,
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/cohorts/grade_submission', authToken, {
      submission_id: submissionId,
      marks,
      remarks,
    });
  }

  async deleteAssignmentSubmission(authToken: string, submissionId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/cohorts/delete_submission_file', authToken, { id: submissionId });
  }

  // Announcements are served by the real AnnouncementService routes:
  // POST /admin/announcements (create, cohort_id in body),
  // POST /admin/announcements/:id/update and /:id/delete (id in path).
  async addCohortAnnouncement(
    authToken: string,
    cohortId: string,
    input: { title: string; content: string; description?: string },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/announcements', authToken, {
      cohort_id: cohortId,
      title: input.title,
      content: input.content,
      ...(input.description ? { description: input.description } : {}),
    });
  }

  async editCohortAnnouncement(authToken: string, id: string, input: { title: string; content: string; description?: string }): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/announcements/${encodeURIComponent(id)}/update`, authToken, {
      title: input.title,
      content: input.content,
      ...(input.description ? { description: input.description } : {}),
    });
  }

  async deleteCohortAnnouncement(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/announcements/${encodeURIComponent(id)}/delete`, authToken, {});
  }

  // ─── Phase 1: Admin Centre Payments ───────────────────────────────────────

  async loadAdminCentrePayments(
    authToken: string,
    input: { fromDate?: string; toDate?: string; status?: string } = {},
  ): Promise<{ fundRequests: Record<string, unknown>[]; walletTransactions: Record<string, unknown>[] }> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/centres/centre_payments', authToken, {
      ...(input.fromDate ? { from_date: input.fromDate } : {}),
      ...(input.toDate ? { to_date: input.toDate } : {}),
      ...(input.status ? { status: input.status } : {}),
    });

    const data = asRecord(payload.data) ?? {};

    return {
      fundRequests: toRecords(data.fund_requests),
      walletTransactions: toRecords(data.wallet_transactions),
    };
  }

  // ─── Phase 1: Admin Wallet Status ─────────────────────────────────────────

  async loadAdminWalletStatus(
    authToken: string,
    input: { centreId?: string; centreName?: string } = {},
  ): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/wallet/index', authToken, {
      ...(input.centreId ? { centre_id: input.centreId } : {}),
      ...(input.centreName ? { centre_name: input.centreName } : {}),
    });

    return toRecords(payload.data);
  }

  // ─── Centres v2 (Naji 2026-10-22): Centre Dashboard + Wallet & Payment ─────
  // Admin/Subadmin-only reads (centre-dashboard-routes.ts on the API).

  async loadCentreDashboard(
    authToken: string,
    input: { period?: string; centreId?: string } = {},
  ): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/centres/dashboard', authToken, {
      ...(input.period ? { period: input.period } : {}),
      ...(input.centreId ? { centre_id: input.centreId } : {}),
    });
    return asRecord(payload.data) ?? {};
  }

  async loadCentreAffiliationFees(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/centres/affiliation_fees', authToken);
    return asRecord(payload.data) ?? {};
  }

  async loadCentreApplicationPayments(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/centres/application_payments', authToken);
    return asRecord(payload.data) ?? {};
  }

  // ─── Phase 1: Notifications (admin) ───────────────────────────────────────

  async loadNotifications(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/notification/index', authToken);
    return toRecords(payload.data);
  }

  /** Is push set up on the server, and how many app users' phones can receive notifications. */
  async loadAppPushStatus(authToken: string): Promise<{ pushEnabled: boolean; devices: number }> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/notification/push_status', authToken);
    const data = asRecord(payload.data) ?? {};
    return { pushEnabled: data.pushEnabled === true, devices: asNumber(data.devices) };
  }

  /**
   * Push a notification to the mobile apps. 'all' also adds it to the app's
   * Notifications list; 'phone' is a test to one person's phone only.
   */
  async sendAppNotification(
    authToken: string,
    input: { title: string; message: string; audience: 'all' | 'phone'; phone?: string },
  ): Promise<{ notificationId: number | null; devices: number; sent: number; failed: number; cleared: number }> {
    const payload = await this.post<LegacyEnvelope<unknown>>('/admin/notification/send', authToken, {
      title: input.title,
      message: input.message,
      audience: input.audience,
      ...(input.phone ? { phone: input.phone } : {}),
    });
    const data = asRecord(payload.data) ?? {};
    return {
      notificationId: data.notificationId === null || data.notificationId === undefined ? null : asNumber(data.notificationId),
      devices: asNumber(data.devices),
      sent: asNumber(data.sent),
      failed: asNumber(data.failed),
      cleared: asNumber(data.cleared),
    };
  }

  // ─── Phase 1: Banners ────────────────────────────────────────────────────

  async loadBanners(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/banners/index', authToken);
    return toRecords(payload.data);
  }

  async addBanner(
    authToken: string,
    input: { title?: string; image?: string; courseId?: string; status?: string; url?: string; isCourseBanner?: boolean },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/banners/add', authToken, {
      title: input.title,
      image: input.image,
      course_id: input.courseId,
      status: input.status,
      url: input.url,
      is_course_banner: input.isCourseBanner ? 1 : 0,
    });
  }

  async editBanner(
    authToken: string,
    id: string,
    input: { title?: string; image?: string; courseId?: string; status?: string; url?: string; isCourseBanner?: boolean },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/banners/edit', authToken, {
      id,
      title: input.title,
      image: input.image,
      course_id: input.courseId,
      status: input.status,
      url: input.url,
      is_course_banner: input.isCourseBanner ? 1 : 0,
    });
  }

  async deleteBanner(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/banners/delete', authToken, { id });
  }

  // ─── Phase 1: FAQ ────────────────────────────────────────────────────────

  async loadFaqs(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/faq/index', authToken);
    return toRecords(payload.data);
  }

  async addFaq(
    authToken: string,
    input: { question: string; answer?: string; status?: string },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/faq/add', authToken, input);
  }

  async editFaq(
    authToken: string,
    id: string,
    input: { question: string; answer?: string; status?: string },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/faq/edit', authToken, { id, ...input });
  }

  async deleteFaq(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/faq/delete', authToken, { id });
  }

  // ─── Phase 1: Contact Settings ────────────────────────────────────────────

  async loadContactSettings(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/settings/contact_settings', authToken);
    return toRecords(payload.data);
  }

  async updateContactSettings(authToken: string, contact: Record<string, string>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/settings/contact_settings', authToken, { contact });
  }

  // ─── Phase 2: Question Bank ─────────────────────────────────────────────

  async loadQuestionBank(
    authToken: string,
    filters: { courseId?: string; subjectId?: string; lessonId?: string; qType?: number } = {},
  ): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/question_bank/index', authToken, {
      ...(filters.courseId ? { course_id: filters.courseId } : {}),
      ...(filters.subjectId ? { subject_id: filters.subjectId } : {}),
      ...(filters.lessonId ? { lesson_id: filters.lessonId } : {}),
      ...(filters.qType !== undefined ? { q_type: filters.qType } : {}),
    });
    return toRecords(payload.data);
  }

  // Naji UAT 2026-05-18 — Question Bank rebuilt to group by Subject.
  async loadQuestionBankSubjects(
    authToken: string,
    filters: { courseId?: string; subjectId?: string } = {},
  ): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/question_bank/subjects', authToken, {
      ...(filters.courseId ? { course_id: filters.courseId } : {}),
      ...(filters.subjectId ? { subject_id: filters.subjectId } : {}),
    });
    return toRecords(payload.data);
  }

  async addQuestion(authToken: string, input: AddQuestionInput): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/question_bank/add', authToken, {
      course_id: input.courseId,
      subject_id: input.subjectId,
      lesson_id: input.lessonId,
      q_type: input.qType ?? 0,
      title: input.title,
      number_of_options: input.numberOfOptions ?? 4,
      options: input.options ?? '[]',
      correct_answers: input.correctAnswers ?? '[]',
      hint: input.hint,
      solution: input.solution,
    });
  }

  async editQuestion(authToken: string, id: string, input: AddQuestionInput): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/question_bank/edit', authToken, {
      id,
      course_id: input.courseId,
      subject_id: input.subjectId,
      lesson_id: input.lessonId,
      q_type: input.qType ?? 0,
      title: input.title,
      number_of_options: input.numberOfOptions ?? 4,
      options: input.options ?? '[]',
      correct_answers: input.correctAnswers ?? '[]',
      hint: input.hint,
      solution: input.solution,
    });
  }

  async deleteQuestion(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/question_bank/delete', authToken, { id });
  }

  // Risha UAT 2026-05-25 — delete every question under a subject in one shot.
  // courseId optional; mirrors the listing's course filter when set.
  async deleteQuestionBankSubject(
    authToken: string,
    subjectId: string,
    courseId?: string,
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/question_bank/delete-by-subject', authToken, {
      subject_id: subjectId,
      ...(courseId ? { course_id: courseId } : {}),
    });
  }

  // TTII 2026-10-12 — Question Bank in Naji's design (question-bank-service).
  async loadQuestionBankOverview(
    authToken: string,
    filters: { courseId?: string; q?: string; qType?: string; createdBy?: string; recent?: boolean } = {},
  ): Promise<unknown> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/question_bank/overview', authToken, {
      ...(filters.courseId ? { course_id: filters.courseId } : {}),
      ...(filters.q ? { q: filters.q } : {}),
      ...(filters.qType ? { q_type: filters.qType } : {}),
      ...(filters.createdBy ? { created_by: filters.createdBy } : {}),
      ...(filters.recent ? { recent: '1' } : {}),
    });
    return payload.data ?? null;
  }

  async loadQuestionBankSubject(authToken: string, subjectId: string): Promise<unknown> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/question_bank/subject', authToken, { subject_id: subjectId });
    return payload.data ?? null;
  }

  async bulkMoveQuestions(authToken: string, ids: number[], subjectId: number): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/question_bank/bulk-move', authToken, { ids, subject_id: subjectId });
  }

  async bulkDeleteQuestions(authToken: string, ids: number[]): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/question_bank/bulk-delete', authToken, { ids });
  }

  // ─── Phase 2: Exams ────────────────────────────────────────────────────

  async loadAdminExams(
    authToken: string,
    filters: { courseId?: string; subjectId?: string; batchId?: string; status?: string } = {},
  ): Promise<AdminExamListSnapshot> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/exam/index', authToken, {
      ...(filters.courseId ? { course_id: filters.courseId } : {}),
      ...(filters.subjectId ? { subject_id: filters.subjectId } : {}),
      ...(filters.batchId ? { batch_id: filters.batchId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
    });

    const data = asRecord(payload.data) ?? {};
    const summary = asRecord(data.summary) ?? {};

    return {
      exams: toRecords(data.exams),
      summary: {
        total: asNumber(summary.total),
        upcoming: asNumber(summary.upcoming),
        expired: asNumber(summary.expired),
        practice: asNumber(summary.practice),
      },
    };
  }

  // Naji 2026-05-09 — Exam Creation wizard. Step 1 saves the basic
  // fields + multi-course/offering as a Draft.
  async saveExamDraft(
    authToken: string,
    input: {
      id?: string;
      title: string;
      course_ids: string[];
      offering_ids: string[];
      from_date: string;
      to_date: string;
      from_time: string;
      to_time: string;
      duration_minutes?: number;
      description?: string;
      // Risha UAT 2026-05-27 — when true, every student attempting the
      // exam gets the questions in a random order.
      shuffle_questions?: boolean;
    },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam/draft/save', authToken, input);
  }

  async getExamDraft(authToken: string, id: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/exam/draft/get', authToken, { id });
    return payload.data ?? {};
  }

  // Naji 2026-05-09 — Student Eligibility table.
  async listStudentEligibility(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam/eligibility', authToken);
    return toRecords(payload.data);
  }

  // Naji 2026-05-09 — Question Bank bulk upload.
  // `dryRun` validates every row and reports ok / invalid / duplicate without
  // writing (the upload preview).
  async bulkAddQuestions(
    authToken: string,
    rows: Record<string, unknown>[],
    opts: { dryRun?: boolean } = {},
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/question_bank/bulk-add', authToken, { rows, ...(opts.dryRun ? { dry_run: '1' } : {}) });
  }

  // TTII 2026-10-09 — Re-examination: one subject re-opened for one student
  // in a window of its own (see re-exam-service on the API).
  async listReExams(authToken: string): Promise<unknown[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/re_exams/list', authToken);
    return Array.isArray(payload.data) ? payload.data : [];
  }
  async scheduleReExams(
    authToken: string,
    input: { exam_id: number; user_ids: number[]; date: string; start_time: string; end_time: string; notes?: string },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/re_exams/schedule', authToken, input);
  }
  async scheduleReExamBatch(
    authToken: string,
    items: Array<{ exam_id: number; user_ids: number[]; date: string; start_time: string; end_time: string; notes?: string }>,
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/re_exams/schedule_batch', authToken, { items });
  }
  async cancelReExam(authToken: string, id: number): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/re_exams/cancel', authToken, { id });
  }

  // Naji 2026-05-09 — Evaluation
  async listEvaluationExams(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam_evaluation/exams', authToken);
    return toRecords(payload.data);
  }
  async listEvaluationSubjects(authToken: string, examId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam_evaluation/subjects', authToken, { exam_id: examId });
    return toRecords(payload.data);
  }
  async listEvaluationStudents(authToken: string, examId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam_evaluation/students', authToken, { exam_id: examId });
    return toRecords(payload.data);
  }
  async submitDescriptiveGrade(authToken: string, input: { attempt_id: number; question_id: number; score: number; remarks?: string }): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam_evaluation/grade', authToken, input);
  }

  // Step 2 — scheduling.
  async getExamSchedulingSuggestions(authToken: string, examId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam/draft/scheduling-suggestions', authToken, { exam_id: examId });
    return toRecords(payload.data);
  }
  async getExamSchedule(authToken: string, examId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam/draft/schedule', authToken, { exam_id: examId });
    return toRecords(payload.data);
  }
  async saveExamSchedule(authToken: string, examId: string, rows: Record<string, unknown>[]): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam/draft/schedule/save', authToken, { exam_id: examId, rows });
  }

  // Step 3 — components.
  async getExamComponents(authToken: string, examId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam/draft/components', authToken, { exam_id: examId });
    return toRecords(payload.data);
  }
  async saveExamComponents(authToken: string, examId: string, rows: Record<string, unknown>[]): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam/draft/components/save', authToken, { exam_id: examId, rows });
  }

  // Step 4 — question assignment (links question_bank rows -> exam_questions).
  async listExamQuestionOptions(authToken: string, examId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam/draft/question-options', authToken, { exam_id: examId });
    return toRecords(payload.data);
  }
  async getExamQuestions(authToken: string, examId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam/draft/questions', authToken, { exam_id: examId });
    return toRecords(payload.data);
  }
  // Risha UAT 2026-08-06 — how many MCQ / descriptive questions each sitting
  // still owes, straight off the Step 3 components. Step 4 used to assume a
  // flat 10 per subject, which made a saved 70-question setup look lost.
  async getExamQuestionPlan(authToken: string, examId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam/draft/question-plan', authToken, { exam_id: examId });
    return toRecords(payload.data);
  }
  async saveExamQuestions(authToken: string, examId: string, questions: Array<{ question_id: number; mark: number; negative_mark?: number }>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam/draft/questions/save', authToken, { exam_id: examId, questions });
  }

  // Step 5 — allocations.
  async getExamEligibleStudents(authToken: string, examId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam/draft/eligible-students', authToken, { exam_id: examId });
    return toRecords(payload.data);
  }
  async getExamAllocations(authToken: string, examId: string): Promise<number[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam/draft/allocations', authToken, { exam_id: examId });
    return Array.isArray(payload.data) ? payload.data.map((v) => Number(v)).filter((n) => Number.isFinite(n)) : [];
  }
  async saveExamAllocations(authToken: string, examId: string, userIds: number[]): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam/draft/allocations/save', authToken, { exam_id: examId, user_ids: userIds });
  }

  // Step 5 — instructions templates + publish.
  async listExamInstructionTemplates(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam/instruction-templates', authToken);
    return toRecords(payload.data);
  }
  async createExamInstructionTemplate(authToken: string, input: { title: string; body: string }): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam/instruction-templates/add', authToken, input);
  }
  async deleteExamInstructionTemplate(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam/instruction-templates/delete', authToken, { id });
  }
  // Risha UAT 2026-08-06 — Step 6 can save its instructions without going
  // through publish, which re-emailed every allocated student.
  async saveExamInstructions(
    authToken: string,
    examId: string,
    input: { instructions: string; notify_email?: boolean; notify_inapp?: boolean },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam/draft/instructions/save', authToken, {
      exam_id: examId,
      instructions: input.instructions,
      notify_email: input.notify_email ?? true,
      notify_inapp: input.notify_inapp ?? true,
    });
  }
  async publishExam(
    authToken: string,
    examId: string,
    input: { instructions?: string; notify_email?: boolean; notify_inapp?: boolean; resend_notification?: boolean },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam/draft/publish', authToken, {
      exam_id: examId,
      // Omitted instructions mean "keep whatever is stored" — sending '' on a
      // re-publish used to blank the saved text.
      ...(input.instructions !== undefined ? { instructions: input.instructions } : {}),
      notify_email: input.notify_email ?? true,
      notify_inapp: input.notify_inapp ?? true,
      resend_notification: input.resend_notification ?? false,
    });
  }

  async addExam(authToken: string, input: AddExamInput): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam/add', authToken, {
      title: input.title,
      description: input.description,
      mark: input.mark,
      duration: input.duration,
      from_date: input.fromDate,
      to_date: input.toDate,
      from_time: input.fromTime,
      to_time: input.toTime,
      course_id: input.courseId,
      subject_id: input.subjectId,
      lesson_id: input.lessonId,
      batch_id: input.batchId,
      free: input.free ?? '0',
      publish_result: input.publishResult ?? 0,
      is_practice: input.isPractice ?? 0,
      question_ids: input.questionIds,
    });
  }

  async editExam(authToken: string, id: string, input: AddExamInput): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam/edit', authToken, {
      id,
      title: input.title,
      description: input.description,
      mark: input.mark,
      duration: input.duration,
      from_date: input.fromDate,
      to_date: input.toDate,
      from_time: input.fromTime,
      to_time: input.toTime,
      course_id: input.courseId,
      subject_id: input.subjectId,
      lesson_id: input.lessonId,
      batch_id: input.batchId,
      free: input.free ?? '0',
      publish_result: input.publishResult ?? 0,
      is_practice: input.isPractice ?? 0,
    });
  }

  // TTII 2026-10-12 — Exams list + View Exam (Naji's design).
  async listExamsV2(authToken: string, courseId?: string): Promise<unknown[]> {
    const payload = await this.get<LegacyEnvelope<{ rows?: unknown[] }>>('/admin/exams/list', authToken, courseId ? { course_id: courseId } : {});
    const rows: unknown = asRecord(payload.data)?.rows;
    return Array.isArray(rows) ? (rows as unknown[]) : [];
  }

  // TTII 2026-10-12 — Exam → Dashboard (one read-only summary).
  async getExamDashboard(authToken: string): Promise<Record<string, unknown> | null> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown> | null>>('/admin/exam_dashboard/summary', authToken);
    return asRecord(payload.data) ?? null;
  }

  async getExamCalendar(authToken: string, from: string, to: string): Promise<unknown[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam_calendar/index', authToken, { from, to });
    return Array.isArray(payload.data) ? payload.data : [];
  }

  /** Exam Submissions (TTII 2026-10-12): one row per allocated student per sitting, plus re-exam rows. */
  async listExamSubmissions(authToken: string, from: string, to: string): Promise<unknown> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/exam_submissions/list', authToken, { from, to });
    return payload.data ?? null;
  }

  /** Null when the sitting, or the student's allocation on it, is not found. */
  async getExamSubmissionDetail(authToken: string, sittingId: number, userId: number): Promise<unknown> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/exam_submissions/detail', authToken, {
      exam_id: String(sittingId),
      user_id: String(userId),
    });
    return payload.data ?? null;
  }

  async getExamOverview(authToken: string, examId: string): Promise<Record<string, unknown> | null> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown> | null>>('/admin/exams/overview', authToken, { exam_id: examId });
    return asRecord(payload.data) ?? null;
  }

  async deleteExam(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam/delete', authToken, { id });
  }


  // ─── Phase 2: Assignments ──────────────────────────────────────────────

  async loadAdminAssignments(
    authToken: string,
    filters: { courseId?: string; cohortId?: string } = {},
  ): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/assignment/index', authToken, {
      ...(filters.courseId ? { course_id: filters.courseId } : {}),
      ...(filters.cohortId ? { cohort_id: filters.cohortId } : {}),
    });
    return toRecords(payload.data);
  }

  async addAssignment(authToken: string, input: AddAssignmentInput): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/assignment/add', authToken, {
      title: input.title,
      description: input.description,
      total_marks: input.totalMarks,
      added_date: input.addedDate,
      due_date: input.dueDate,
      from_time: input.fromTime,
      to_time: input.toTime,
      instructions: input.instructions,
      file: input.file,
      course_id: input.courseId,
      cohort_id: input.cohortId,
    });
  }

  async editAssignment(authToken: string, id: string, input: AddAssignmentInput): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/assignment/edit', authToken, {
      id,
      title: input.title,
      description: input.description,
      total_marks: input.totalMarks,
      due_date: input.dueDate,
      from_time: input.fromTime,
      to_time: input.toTime,
      instructions: input.instructions,
      file: input.file,
      course_id: input.courseId,
      cohort_id: input.cohortId,
    });
  }

  async deleteAssignment(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/assignment/delete', authToken, { id });
  }

  async loadAssignmentSubmissions(authToken: string, assignmentId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/assignment/submissions', authToken, {
      assignment_id: assignmentId,
    });
    return toRecords(payload.data);
  }

  async evaluateSubmission(
    authToken: string,
    submissionId: string,
    marks: string,
    remarks?: string,
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/assignment/evaluate', authToken, {
      id: submissionId,
      marks,
      remarks: remarks ?? '',
    });
  }

  // Naji UAT 2026-05-22 — admin verification publishes a Pending
  // Verification submission to Result Published.
  async verifySubmission(authToken: string, submissionId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/assignment/verify', authToken, { id: submissionId });
  }

  // ─── Exam → Result (TTII 2026-10-08) ───────────────────────────────────
  // One result sheet per exam and ONE publish action; see exam-results-service.

  async listExamResultSheets(authToken: string): Promise<unknown[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/exam_results/list', authToken);
    return Array.isArray(payload.data) ? payload.data : [];
  }

  async getExamResultSheet(authToken: string, examId: string): Promise<Record<string, unknown> | null> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown> | null>>('/admin/exam_results/detail', authToken, { exam_id: examId });
    return asRecord(payload.data) ?? null;
  }

  async publishExamResultSheet(authToken: string, examId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam_results/publish', authToken, { exam_id: examId });
  }

  // ─── Supplementary exams (TTII 2026-10-16) ─────────────────────────────
  // A new, named exam from a finished exam's results for the students who
  // failed (or missed) some subjects; see supplementary-exam-service on the API.

  /** The whole envelope: `status: 0` carries why one cannot be created yet. */
  async getSupplementaryDraft(authToken: string, examId: number): Promise<Record<string, unknown>> {
    return this.get<Record<string, unknown>>('/admin/exam_supplementary/draft', authToken, { exam_id: String(examId) });
  }

  async createSupplementaryExam(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/exam_supplementary/create', authToken, input);
  }

  /** What the Create / Edit Exam wizard needs to know about a supplementary exam. */
  async getSupplementaryInfo(authToken: string, examId: string): Promise<Record<string, unknown> | null> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown> | null>>('/admin/exam_supplementary/info', authToken, { exam_id: examId });
    return asRecord(payload.data) ?? null;
  }

  /** The supplementary exams linked to an exam, for its Result page. */
  async getSupplementaryForResult(authToken: string, examId: string): Promise<Record<string, unknown> | null> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown> | null>>('/admin/exam_supplementary/for_result', authToken, { exam_id: examId });
    return asRecord(payload.data) ?? null;
  }

  // ─── Phase 2: Exam Evaluation ──────────────────────────────────────────

  async loadExamEvaluations(
    authToken: string,
    filters: { examId?: string; courseId?: string } = {},
  ): Promise<AdminExamEvaluationSnapshot> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/Exam_evaluation/index', authToken, {
      ...(filters.examId ? { exam_id: filters.examId } : {}),
      ...(filters.courseId ? { course_id: filters.courseId } : {}),
    });

    const data = asRecord(payload.data) ?? {};

    return {
      exams: toRecords(data.exams),
      pendingEvaluations: toRecords(data.pendingEvaluations),
    };
  }

  // ─── Phase 2: Re-Examination ───────────────────────────────────────────

  // ─── Phase 2: Entrance Exams ───────────────────────────────────────────

  async loadEntranceExams(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/entrance_exam/index', authToken);
    return toRecords(payload.data);
  }

  async addEntranceExam(authToken: string, input: AddEntranceExamInput): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/entrance_exam/add', authToken, {
      title: input.title,
      description: input.description,
      total_marks: input.totalMarks,
      duration: input.duration,
      exam_date: input.examDate,
      from_time: input.fromTime,
      to_time: input.toTime,
      course_id: input.courseId,
      status: input.status ?? 'draft',
      question_ids: input.questionIds ?? '[]',
    });
  }

  async editEntranceExam(authToken: string, id: string, input: AddEntranceExamInput): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/entrance_exam/edit', authToken, {
      id,
      title: input.title,
      description: input.description,
      total_marks: input.totalMarks,
      duration: input.duration,
      exam_date: input.examDate,
      from_time: input.fromTime,
      to_time: input.toTime,
      course_id: input.courseId,
      status: input.status ?? 'draft',
      question_ids: input.questionIds ?? '[]',
    });
  }

  async deleteEntranceExam(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/entrance_exam/delete', authToken, { id });
  }

  async loadEntranceExamRegistrations(authToken: string, examId?: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/entrance_exam/registrations', authToken, {
      ...(examId ? { exam_id: examId } : {}),
    });
    return toRecords(payload.data);
  }

  async loadEntranceExamResults(authToken: string, examId?: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/entrance_exam/results', authToken, {
      ...(examId ? { exam_id: examId } : {}),
    });
    return toRecords(payload.data);
  }

  // ─── Phase 3: Operations & People ───────────────────────────────────────

  async loadInstructors(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/instructor/index', authToken);
    return toRecords(payload.data);
  }

  async loadAdminUsers(authToken: string, roleId: number): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>(
      roleId === 1 ? '/admin/admin/index' : '/admin/sub_admin/index',
      authToken,
    );
    return toRecords(payload.data);
  }

  async addAdminCohort(authToken: string, input: AddAdminCohortInput): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/cohorts/add', authToken, {
      title: input.title,
      cohort_code: input.cohortCode,
      course_id: input.courseId,
      subject_id: input.subjectId,
      centre_id: input.centreId,
      instructor_id: input.instructorId,
      start_date: input.startDate,
      end_date: input.endDate,
      language_id: input.languageId,
      offering_ids: input.offeringIds,
      course_ids: input.courseIds,
    });
  }

  async editAdminCohort(authToken: string, cohortId: string, input: AddAdminCohortInput): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/cohorts/edit', authToken, {
      id: cohortId,
      title: input.title,
      cohort_code: input.cohortCode,
      course_id: input.courseId,
      subject_id: input.subjectId,
      centre_id: input.centreId,
      instructor_id: input.instructorId,
      start_date: input.startDate,
      end_date: input.endDate,
      language_id: input.languageId,
      offering_ids: input.offeringIds,
      course_ids: input.courseIds,
    });
  }

  async loadCourseFees(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/course_fee/index', authToken);
    return toRecords(payload.data);
  }

  async loadFeeInstallments(
    authToken: string,
    filters: { courseId?: string; status?: string; search?: string; centreId?: string; studentId?: string; paymentStatus?: string } = {},
  ): Promise<{ counts: Record<string, number>; items: Record<string, unknown>[] }> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/fee_management/installments', authToken, {
      ...(filters.courseId ? { course_id: filters.courseId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.search ? { search: filters.search } : {}),
      ...(filters.centreId ? { centre_id: filters.centreId } : {}),
      ...(filters.studentId ? { student_id: filters.studentId } : {}),
      ...(filters.paymentStatus ? { payment_status: filters.paymentStatus } : {}),
    });
    const data = asRecord(payload.data) ?? {};
    const countsRaw = asRecord(data.counts) ?? {};
    return {
      counts: {
        fully_added: asNumber(countsRaw.fully_added),
        partially_added: asNumber(countsRaw.partially_added),
        not_added: asNumber(countsRaw.not_added),
      },
      items: toRecords(data.items),
    };
  }

  async loadPaymentStatus(
    authToken: string,
    filters: { courseId?: string; centreId?: string; search?: string; paymentStatus?: string; dueDateFrom?: string; dueDateTo?: string } = {},
  ): Promise<AdminPaymentStatusSnapshot> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/fee_management/payment_status', authToken, {
      ...(filters.courseId ? { course_id: filters.courseId } : {}),
      ...(filters.centreId ? { centre_id: filters.centreId } : {}),
      ...(filters.search ? { search: filters.search } : {}),
      ...(filters.paymentStatus ? { payment_status: filters.paymentStatus } : {}),
      ...(filters.dueDateFrom ? { due_date_from: filters.dueDateFrom } : {}),
      ...(filters.dueDateTo ? { due_date_to: filters.dueDateTo } : {}),
    });

    const data = asRecord(payload.data) ?? {};
    const countsRaw = asRecord(data.counts) ?? {};
    const amountsRaw = asRecord(data.amounts) ?? {};

    return {
      counts: {
        overdue: asNumber(countsRaw.overdue),
        due: asNumber(countsRaw.due),
        upcoming: asNumber(countsRaw.upcoming),
        paid: asNumber(countsRaw.paid),
        overdue_amount: asNumber(amountsRaw.overdue),
        due_amount: asNumber(amountsRaw.due),
        upcoming_amount: asNumber(amountsRaw.upcoming),
        paid_amount: asNumber(amountsRaw.paid),
      },
      installments: toRecords(data.installments),
    };
  }

  async loadCohortAttendance(authToken: string, cohortId?: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/cohorts/attendance', authToken, {
      ...(cohortId ? { cohort_id: cohortId } : {}),
    });
    return toRecords(payload.data);
  }

  async loadScholarships(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/scholarships/index', authToken);
    return toRecords(payload.data);
  }

  // ─── Phase 4: CRM & Content ───────────────────────────────────────────────

  async loadCounsellors(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/counsellor/index', authToken);
    return toRecords(payload.data);
  }

  async loadCounsellorTargets(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/counsellor_target/index', authToken);
    return toRecords(payload.data);
  }

  async loadAssociates(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/associates/index', authToken);
    return toRecords(payload.data);
  }

  // TTII 2026-10-12 — read-only profile stats (applications, converted
  // students, monthly trend, activity) for the Counsellor / Associate profile.
  async loadStaffProfileStats(authToken: string, kind: 'counsellor' | 'associates', id: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>(`/admin/${kind}/profile_stats`, authToken, { id });
    return asRecord(payload.data) ?? {};
  }

  // TTII 2026-10-12 — Counsellor Management → Teams and Groups (organisational
  // only). Refusals come back as { status: 0, message } and throw an ApiError
  // carrying that message; successes resolve to the server's message.
  async loadCounsellorTeams(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/teams/index', authToken);
    return asRecord(payload.data) ?? {};
  }
  async loadCounsellorTeam(authToken: string, id: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/teams/view', authToken, { id });
    return asRecord(payload.data) ?? {};
  }
  async loadCounsellorOrgOptions(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/teams/options', authToken);
    return asRecord(payload.data) ?? {};
  }
  async loadCounsellorMembership(authToken: string, userId: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/teams/membership', authToken, { user_id: userId });
    return asRecord(payload.data) ?? {};
  }
  async saveCounsellorTeam(authToken: string, body: Record<string, unknown>): Promise<{ message: string; id: string }> {
    const path = body.id ? '/admin/teams/update' : '/admin/teams/create';
    const payload = await this.post<LegacyEnvelope<unknown>>(path, authToken, body);
    const data = asRecord(payload.data) ?? {};
    return { message: payload.message ?? 'Saved.', id: idText(data.id) || idText(body.id) };
  }
  async deleteCounsellorTeam(authToken: string, id: string): Promise<string> {
    const payload = await this.post<LegacyEnvelope<unknown>>('/admin/teams/delete', authToken, { id });
    return payload.message ?? 'Team deleted.';
  }
  async addCounsellorTeamMembers(authToken: string, teamId: string, userIds: string[]): Promise<string> {
    const payload = await this.post<LegacyEnvelope<unknown>>('/admin/teams/add_members', authToken, { team_id: teamId, user_ids: userIds });
    return payload.message ?? 'Members added.';
  }
  async removeCounsellorTeamMember(authToken: string, teamId: string, userId: string): Promise<string> {
    const payload = await this.post<LegacyEnvelope<unknown>>('/admin/teams/remove_member', authToken, { team_id: teamId, user_id: userId });
    return payload.message ?? 'Member removed.';
  }
  async loadCounsellorGroups(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/groups/index', authToken);
    return asRecord(payload.data) ?? {};
  }
  async loadCounsellorGroup(authToken: string, id: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/groups/view', authToken, { id });
    return asRecord(payload.data) ?? {};
  }
  async saveCounsellorGroup(authToken: string, body: Record<string, unknown>): Promise<{ message: string; id: string }> {
    const path = body.id ? '/admin/groups/update' : '/admin/groups/create';
    const payload = await this.post<LegacyEnvelope<unknown>>(path, authToken, body);
    const data = asRecord(payload.data) ?? {};
    return { message: payload.message ?? 'Saved.', id: idText(data.id) || idText(body.id) };
  }
  async deleteCounsellorGroup(authToken: string, id: string): Promise<string> {
    const payload = await this.post<LegacyEnvelope<unknown>>('/admin/groups/delete', authToken, { id });
    return payload.message ?? 'Group deleted.';
  }
  async addCounsellorGroupTeams(authToken: string, groupId: string, teamIds: string[]): Promise<string> {
    const payload = await this.post<LegacyEnvelope<unknown>>('/admin/groups/add_teams', authToken, { group_id: groupId, team_ids: teamIds });
    return payload.message ?? 'Teams assigned.';
  }
  async addCounsellorGroupCounsellors(authToken: string, groupId: string, userIds: string[]): Promise<string> {
    const payload = await this.post<LegacyEnvelope<unknown>>('/admin/groups/add_counsellors', authToken, { group_id: groupId, user_ids: userIds });
    return payload.message ?? 'Counsellors added.';
  }
  async removeCounsellorGroupCounsellor(authToken: string, groupId: string, userId: string): Promise<string> {
    const payload = await this.post<LegacyEnvelope<unknown>>('/admin/groups/remove_counsellor', authToken, { group_id: groupId, user_id: userId });
    return payload.message ?? 'Counsellor removed.';
  }
  async removeCounsellorGroupTeam(authToken: string, groupId: string, teamId: string): Promise<string> {
    const payload = await this.post<LegacyEnvelope<unknown>>('/admin/groups/remove_team', authToken, { group_id: groupId, team_id: teamId });
    return payload.message ?? 'Team removed.';
  }

  // Centres v2 (Naji 2026-10-22) — Centre Onboarding + Affiliation & Agreements
  // (apps/api/src/routes/centre-onboarding-routes.ts). Admin / Subadmin only.
  // Reads resolve to the raw `data` (parsed by pages/centres/onboarding/*-model.ts);
  // refusals ({ status: 0, message }) throw an ApiError carrying the message.

  async loadCentreOnboarding(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/centres/onboarding/index', authToken);
    return asRecord(payload.data) ?? {};
  }
  async loadCentreOnboardingRecord(authToken: string, id: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/centres/onboarding/view', authToken, { id });
    return asRecord(payload.data) ?? {};
  }
  async checkCentreLeadDuplicates(authToken: string, query: { email: string; mobile: string; excludeId: string }): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/centres/onboarding/duplicates', authToken, {
      email: query.email, mobile: query.mobile, exclude_id: query.excludeId,
    });
    return asRecord(payload.data) ?? {};
  }
  async loadAffiliationNumbers(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/centres/onboarding/next_numbers', authToken);
    return asRecord(payload.data) ?? {};
  }
  async centreOnboardingAction(
    authToken: string,
    action: 'create' | 'update' | 'send_link' | 'expire_link' | 'verify' | 'approve' | 'request_changes' | 'reject' | 'reopen' | 'upload_agreement' | 'complete',
    body: Record<string, unknown>,
  ): Promise<{ message: string; data: Record<string, unknown> }> {
    const payload = await this.post<LegacyEnvelope<unknown>>(`/admin/centres/onboarding/${action}`, authToken, body);
    return { message: payload.message ?? 'Saved.', data: asRecord(payload.data) ?? {} };
  }
  async loadAffiliation(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/centres/affiliation/index', authToken);
    return asRecord(payload.data) ?? {};
  }
  async affiliationAction(
    authToken: string,
    action: 'mark_fee_paid' | 'regenerate_pdf',
    body: Record<string, unknown>,
  ): Promise<{ message: string; data: Record<string, unknown> }> {
    const payload = await this.post<LegacyEnvelope<unknown>>(`/admin/centres/affiliation/${action}`, authToken, body);
    return { message: payload.message ?? 'Saved.', data: asRecord(payload.data) ?? {} };
  }
  /** The signed agreement PDF (max 10 MB), checked by content on the server. */
  async uploadCentreAgreementFile(authToken: string, onboardingId: string, file: File): Promise<{ url: string; name: string; sig: string }> {
    const formData = new FormData();
    formData.append('file', file);
    const url = `${this.apiClient.getBaseUrl()}admin/centres/onboarding/agreement_file?id=${encodeURIComponent(onboardingId)}&auth_token=${encodeURIComponent(authToken)}`;
    const response = await fetch(url, { method: 'POST', body: formData });
    const contentType = response.headers.get('content-type') ?? '';
    if (!response.ok || !contentType.includes('application/json')) {
      throw new Error(response.status === 413 ? 'Max 10 MB' : `Upload failed (${response.status}). Please try again.`);
    }
    const payload = (await response.json()) as Record<string, unknown>;
    const data = asRecord(payload.data) ?? {};
    if (payload.status !== 1 || typeof data.url !== 'string') {
      throw new Error(typeof payload.message === 'string' && payload.message ? payload.message : 'Upload failed');
    }
    return { url: data.url, name: typeof data.name === 'string' ? data.name : file.name, sig: typeof data.sig === 'string' ? data.sig : '' };
  }

  // TTII 2026-10-12 — Associate Management in Naji's design
  // (apps/api/src/operations/associate-admin-service.ts + associate-communications-service.ts).
  // The pages parse these payloads with pages/associates/associate-mgmt-model.ts.

  async loadAssociateDashboard(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/associates/dashboard_stats', authToken);
    return asRecord(payload.data) ?? {};
  }

  /** One page (or, with `all: '1'`, every row up to the server cap) of associate-owned leads / students. */
  async loadAssociateStudents(authToken: string, query: Record<string, string>): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/associates/students_list', authToken, query);
    return asRecord(payload.data) ?? {};
  }

  async loadAssociateOnboarding(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/associates/onboarding_list', authToken);
    return toRecords(payload.data);
  }

  /** One page (or, with `all: '1'`, every match up to the server cap) of the communications log. */
  async loadAssociateCommunications(authToken: string, query: Record<string, string>): Promise<{ message: string; data: Record<string, unknown> }> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/associates/communications/list', authToken, query);
    return { message: asString(payload.message), data: asRecord(payload.data) ?? {} };
  }

  /** Records a conversation that already happened. Sends nothing. */
  async logAssociateCommunication(
    authToken: string,
    input: { associateId: string; channel: string; direction: string; subject: string; message: string },
  ): Promise<{ status: number; message: string }> {
    const payload = await this.post<Record<string, unknown>>('/admin/associates/communications/add', authToken, {
      associate_id: input.associateId,
      channel: input.channel,
      direction: input.direction,
      subject: input.subject,
      message: input.message,
    });
    return { status: asNumber(payload.status), message: asString(payload.message) };
  }


  async loadDocumentRequests(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/documents/requests', authToken);
    return toRecords(payload.data);
  }

  async loadDocumentsIssued(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/documents/issued', authToken);
    return toRecords(payload.data);
  }

  async loadDocumentsDelivery(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/documents/delivery', authToken);
    return toRecords(payload.data);
  }

  async loadEvents(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/events/index', authToken);
    return toRecords(payload.data);
  }

  async addEvent(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/events/add', authToken, input);
  }

  async editEvent(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/events/edit', authToken, { id, ...input });
  }

  async deleteEvent(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/events/delete', authToken, { id });
  }

  async loadCirculars(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/circulars/index', authToken);
    return toRecords(payload.data);
  }

  async addCircular(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/circulars/add', authToken, input);
  }

  async editCircular(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/circulars/edit', authToken, { id, ...input });
  }

  async deleteCircular(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/circulars/delete', authToken, { id });
  }

  async loadMentorshipHistory(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/mentorship/history', authToken);
    return toRecords(payload.data);
  }

  async loadMentorshipAnalysis(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/mentorship/analysis', authToken);
    return asRecord(payload.data) ?? {};
  }

  // ── Phase 5: Integrations & Polish ──────────────────────────────

  async loadChatSupport(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/chat_support', authToken);
    return toRecords(payload.data);
  }

  async loadChatConversations(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/chat_support/conversations', authToken);
    const data = asRecord(payload.data) ?? {};
    return toRecords(data.conversations);
  }

  async loadChatMessages(authToken: string, chatId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/chat_support/messages', authToken, { chat_id: chatId });
    const data = asRecord(payload.data) ?? {};
    return toRecords(data.messages);
  }

  async sendChatMessage(authToken: string, chatId: string, message: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/chat_support/send', authToken, { chat_id: chatId, message });
  }

  async loadTrainingVideos(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/training_videos', authToken);
    return toRecords(payload.data);
  }

  async loadEnrollments(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/enrol/index', authToken);
    return toRecords(payload.data);
  }

  async loadFeeds(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/feed/index', authToken);
    return toRecords(payload.data);
  }

  async addFeed(authToken: string, input: { title: string; image?: string; course_id: string; instructor_id?: string; description: string }): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/feed/add', authToken, input);
  }

  async editFeed(authToken: string, id: string, input: { title: string; image?: string; course_id: string; instructor_id?: string; description: string }): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/feed/edit', authToken, { id, ...input });
  }

  async deleteFeed(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/feed/delete', authToken, { id });
  }

  async loadIntegrations(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/integration/index', authToken);
    return toRecords(payload.data);
  }

  async loadUserFeedbacks(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/review/index', authToken);
    return toRecords(payload.data);
  }

  async addReview(authToken: string, input: { course_id: string; user_id: string; rating: string; review: string }): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/review/add', authToken, input);
  }

  async editReview(authToken: string, id: string, input: { course_id: string; user_id: string; rating: string; review: string }): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/review/edit', authToken, { id, ...input });
  }

  async deleteReview(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/review/delete', authToken, { id });
  }

  async loadLanguages(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/language/index', authToken);
    return toRecords(payload.data);
  }

  async loadCountries(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/country/index', authToken);
    return toRecords(payload.data);
  }

  async addLanguage(authToken: string, title: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/language/add', authToken, { title });
  }

  async editLanguage(authToken: string, id: string, title: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/language/edit', authToken, { id, title });
  }

  async deleteLanguage(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/language/delete', authToken, { id });
  }

  // ── Phase 6: Additional pages ──────────────────────────────────

  async loadRoles(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/roles/index', authToken);
    return toRecords(payload.data);
  }

  async loadStudentPayments(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/student_payments/index', authToken);
    return toRecords(payload.data);
  }

  async loadEnquiries(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/enquiries/index', authToken);
    return asRecord(payload.data) ?? {};
  }

  async loadBooks(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/books/index', authToken);
    return toRecords(payload.data);
  }

  async loadReferrals(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/referrals/index', authToken);
    return toRecords(payload.data);
  }

  async loadShortContent(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/short_content/index', authToken);
    return asRecord(payload.data) ?? {};
  }

  async loadTestimonials(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/testimonials/index', authToken);
    return toRecords(payload.data);
  }

  async loadPackages(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/packages/index', authToken);
    return toRecords(payload.data);
  }

  // ─── Phase A: CRUD methods ───────────────────────────────────────────────

  async addInstructor(authToken: string, input: { name: string; email: string; phone?: string | undefined; bio?: string | undefined; status?: number | undefined }): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/instructor/add', authToken, input);
  }

  async editInstructor(authToken: string, id: string, input: { name: string; email: string; phone?: string | undefined; bio?: string | undefined; status?: number | undefined }): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/instructor/edit', authToken, { id, ...input });
  }

  async deleteInstructor(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/instructor/delete', authToken, { id });
  }

  // Resend the welcome email with a fresh temp password for any user
  // (role-agnostic). The backend regenerates the password hash so the
  // emailed credentials are usable immediately.
  async resendLoginCredentials(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/user/resend_credentials', authToken, { id });
  }

  async addUser(authToken: string, input: { name: string; email: string; phone?: string | undefined; role_id: number; image?: string | undefined }): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/user/add', authToken, input);
  }

  async editUser(
    authToken: string,
    id: string,
    input: { name: string; phone?: string | undefined; status?: number | undefined; image?: string | undefined },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/user/edit', authToken, { id, ...input });
  }

  async deleteUserAccount(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/user/delete', authToken, { id });
  }

  /** Fetch the currently-signed-in user's display fields (name, email,
   * image, role) for the admin navbar greeting. Hits the same /auth/me
   * endpoint as the auth bootstrap but unwraps the new display fields. */
  async loadMyProfile(authToken: string): Promise<{ userId: string; roleId: number; name: string; email: string; image: string }> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/auth/me', authToken);
    const data = payload.data ?? {};
    return {
      userId: asString(data.user_id) || '',
      roleId: Number(data.role_id) || 0,
      name: asString(data.name) || '',
      email: asString(data.email) || '',
      image: asString(data.image) || '',
    };
  }

  /** Navbar global search — a few students + courses for the typed text. */
  async globalSearch(authToken: string, q: string): Promise<{
    students: Array<{ id: string; name: string; studentId: string; contact: string; course: string }>;
    courses: Array<{ id: string; title: string; code: string }>;
  }> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/search/global', authToken, { q });
    const data = asRecord(payload.data) ?? {};
    return {
      students: toRecords(data.students).map((s) => ({
        id: asString(s.id),
        name: asString(s.name),
        studentId: asString(s.studentId),
        contact: asString(s.contact),
        course: asString(s.course),
      })),
      courses: toRecords(data.courses).map((c) => ({ id: asString(c.id), title: asString(c.title), code: asString(c.code) })),
    };
  }

  /** The signed-in user's own password (`/profile/change_password`). */
  async changeMyPassword(authToken: string, password: string, confirmPassword: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/profile/change_password', authToken, {
      password,
      confirm_password: confirmPassword,
    });
  }

  // ── Admin permissions (Track 3, 2026-04-30) ──────────────────────
  // Naji 2026-05-09 — overview for the Roles & Permissions page.
  async loadRolesPermissionsOverview(authToken: string): Promise<{
    users: Array<Record<string, unknown>>;
    total_permissions: number;
  }> {
    const payload = await this.get<LegacyEnvelope<{ users?: unknown; total_permissions?: number }>>(
      '/admin/roles/permissions-overview',
      authToken,
    );
    const data = payload.data ?? {};
    const users = Array.isArray(data.users) ? data.users.filter((u): u is Record<string, unknown> => typeof u === 'object' && u !== null) : [];
    return { users, total_permissions: Number(data.total_permissions ?? 0) };
  }

  async listAdminPermissionsCatalog(authToken: string): Promise<Array<Record<string, unknown>>> {
    const payload = await this.get<LegacyEnvelope<Array<Record<string, unknown>>>>(
      '/admin/permissions/catalog',
      authToken,
    );
    return Array.isArray(payload.data) ? payload.data : [];
  }

  async listUserAdminPermissions(authToken: string, userId: string): Promise<number[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>(
      '/admin/permissions/user',
      authToken,
      { user_id: userId },
    );
    return Array.isArray(payload.data) ? payload.data.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0) : [];
  }

  async setUserAdminPermissions(authToken: string, userId: string, permissionIds: number[]): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/permissions/user/set', authToken, {
      user_id: userId,
      permission_ids: permissionIds,
    });
  }

  // TTII 2026-10-12 — read-only side-cars for Instructors / Admin Users / Roles
  // in Naji's design (apps/api/src/operations/people-admin-service.ts).

  /** Live users per built-in role, with how many are disabled. */
  async loadRoleSummary(authToken: string): Promise<Array<{ roleId: number; total: number; disabled: number }>> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/people/role_summary', authToken);
    return toRecords(payload.data).map((r) => ({
      roleId: asNumber(r.roleId),
      total: asNumber(r.total),
      disabled: asNumber(r.disabled),
    }));
  }

  /** Super Admin / Admin user id → ISO instant of their newest sign-in. */
  async loadAdminLastSignIns(authToken: string): Promise<Record<string, string>> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/people/admin_last_sign_in', authToken);
    const data = asRecord(payload.data) ?? {};
    const out: Record<string, string> = {};
    for (const [id, at] of Object.entries(data)) {
      const iso = asString(at);
      if (iso) out[id] = iso;
    }
    return out;
  }

  /** One instructor's profile plus the cohorts, live sessions and assignments they handle. */
  async loadInstructorOverview(authToken: string, id: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/instructor/overview', authToken, { id });
    return asRecord(payload.data) ?? {};
  }

  /**
   * Administration → Audit Logs: one server-filtered page of sign-in events and
   * application / payment actions, plus the KPI counts and event list
   * (apps/api/src/operations/audit-log-service.ts). Read-only.
   */
  async loadAuditLogs(authToken: string, query: Record<string, string>): Promise<Record<string, unknown> | null> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown> | null>>('/admin/audit_logs/list', authToken, query);
    return asRecord(payload.data) ?? null;
  }

  async addAssociate(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/associates/add', authToken, input);
  }

  async editAssociate(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/associates/edit', authToken, { id, ...input });
  }

  async deleteAssociate(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/associates/delete', authToken, { id });
  }

  async addCounsellor(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/counsellor/add', authToken, input);
  }

  async editCounsellor(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/counsellor/edit', authToken, { id, ...input });
  }

  async deleteCounsellor(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/counsellor/delete', authToken, { id });
  }

  async addCounsellorTarget(authToken: string, input: { user_id: string; target_type: string; target_value: number; period_from: string; period_to: string; remarks?: string | undefined }): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/counsellor_target/add', authToken, input);
  }

  async editCounsellorTarget(authToken: string, id: string, input: { user_id: string; target_type: string; target_value: number; period_from: string; period_to: string; remarks?: string | undefined }): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/counsellor_target/edit', authToken, { id, ...input });
  }

  async deleteCounsellorTarget(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/counsellor_target/delete', authToken, { id });
  }


  // ── Email verification (MX + disposable check, no OTP) ────────────────────

  async verifyEmail(
    authToken: string,
    email: string,
  ): Promise<{ valid: boolean; message: string; reason?: string; suggestion?: string }> {
    const payload = await this.get<{
      status?: number | string;
      message?: string;
      data?: { valid?: boolean; reason?: string; message?: string; suggestion?: string };
    }>(
      '/admin/email/verify',
      authToken,
      { email },
    );
    const valid = payload.status === 1 || payload.status === '1';
    return {
      valid,
      message: payload.data?.message ?? payload.message ?? '',
      ...(payload.data?.reason ? { reason: payload.data.reason } : {}),
      ...(payload.data?.suggestion ? { suggestion: payload.data.suggestion } : {}),
    };
  }

  // ── Quiz questions for lesson_files (lesson-builder dialog) ────────────────

  async listLessonQuizQuestions(authToken: string, lessonFileId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>(
      '/admin/course/lesson_files/quiz_questions',
      authToken,
      { id: lessonFileId },
    );
    return toRecords(payload.data);
  }

  async replaceLessonQuizQuestions(
    authToken: string,
    lessonFileId: string,
    questions: Array<{
      question: string;
      option_a?: string;
      option_b?: string;
      option_c?: string;
      option_d?: string;
      correct_answer: string;
    }>,
  ): Promise<{ count: number }> {
    const payload = await this.post<LegacyEnvelope<{ count: number }>>(
      '/admin/course/lesson_files/quiz_questions/replace',
      authToken,
      { id: lessonFileId, questions },
    );
    return payload.data ?? { count: 0 };
  }

  // ── Applications Phase B ────────────────────────────────────────────────────

  async getApplication(authToken: string, id: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/applications/get', authToken, { id });
    return asRecord(payload.data) ?? {};
  }

  async createApplication(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/add', authToken, input);
  }

  async editApplication(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/edit', authToken, { id, ...input });
  }

  // Reassign only the pipeline + pipeline user of a lead/application. Partial
  // update — does not touch any other field (unlike editApplication).
  async reassignApplicationPipeline(
    authToken: string,
    id: string,
    pipeline: string,
    pipelineUser: string,
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/reassign_pipeline', authToken, {
      id,
      pipeline,
      pipeline_user: pipelineUser,
    });
  }

  async deleteApplication(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/delete', authToken, { id });
  }

  async updateApplicationStatus(authToken: string, id: string, status: string, rejectReason?: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/update_status', authToken, { id, status, reject_reason: rejectReason || '' });
  }

  // ─── Phase C: Student Detail & Actions ────────────────────────────────────

  async getStudentDetail(authToken: string, studentId: string): Promise<Record<string, unknown>> {
    const payload = await this.get<Record<string, unknown>>('/admin/students/view', authToken, { id: studentId });
    return payload;
  }

  async getStudentAnalytics(authToken: string, studentId: string): Promise<Record<string, unknown>> {
    const payload = await this.get<Record<string, unknown>>('/admin/students/analytics', authToken, { id: studentId });
    return payload;
  }

  /** The student's Grades & Performance data (Risha 2026-12-12): submitted exam papers and completed assignments. */
  async getStudentGrades(authToken: string, studentId: string): Promise<{ exams: Record<string, unknown>[]; assignments: Record<string, unknown>[] }> {
    const payload = await this.get<{ status?: unknown; message?: unknown; data?: { exams?: unknown; assignments?: unknown } }>('/admin/students/grades', authToken, { id: studentId });
    if (payload.status !== 1) throw new Error(typeof payload.message === 'string' && payload.message ? payload.message : 'Could not load grades.');
    const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object') : []);
    return { exams: rows(payload.data?.exams), assignments: rows(payload.data?.assignments) };
  }

  async changeStudentUsername(authToken: string, studentId: string, username: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/students/change_username', authToken, { id: studentId, username });
  }

  async changeStudentPassword(authToken: string, studentId: string, password: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/students/change_password', authToken, { id: studentId, password });
  }

  async editStudentEnrollmentId(authToken: string, studentId: string, enrollmentId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/students/edit_enrollment_id', authToken, { id: studentId, enrollment_id: enrollmentId });
  }

  // Naji UAT 2026-05-12 — full Edit Enrolment from the Enrollments tab on
  // the Student View page. Backend updates enrol fields directly and
  // pushes offering/combination onto the linked applications row.
  async updateEnrolment(
    authToken: string,
    enrolId: string,
    fields: Partial<{
      enrollment_id: string;
      enrollment_status: string;
      mode_of_study: string;
      preferred_language: string;
      offering_id: string;
      combination_id: string;
      pipeline: string;
      pipeline_user: string;
      lead_source: string;
    }>,
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/enrol/update', authToken, { enrol_id: enrolId, ...fields });
  }

  async loadCertificateCombinations(authToken: string, filters?: Record<string, string>): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/certificate_combinations', authToken, filters);
    return toRecords(payload.data);
  }

  // Naji UAT 2026-05-14 — Add another enrolment for an existing student.
  async addAdditionalEnrolment(
    authToken: string,
    studentId: string,
    fields: {
      course_id: string;
      offering_id?: string;
      combination_id?: string;
      mode_of_study?: string;
      preferred_language?: string;
      pipeline?: string;
      pipeline_user?: string;
      lead_source?: string;
      reference_student_id?: string;
      registration_fee?: string;
      discount?: string;
      discount_type?: string;
      gst_percent?: string;
      final_course_fee?: string;
      payment_mode?: 'link' | 'manual' | 'draft';
      manual_payment_mode?: string;
      manual_reference?: string;
    },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/students/${encodeURIComponent(studentId)}/add-enrolment`, authToken, fields);
  }

  // Naji UAT 2026-05-14 — duplicate-check used by the Add Lead form's
  // email/phone onBlur to surface a red banner before the admin keeps typing.
  async checkLeadDuplicate(authToken: string, params: { email?: string; phone?: string }): Promise<{
    matches: Array<{ id: number; name: string | null; student_id: string | null; user_email: string | null; phone: string | null; match_via: 'email' | 'phone' | 'both' }>;
  }> {
    const payload = await this.get<LegacyEnvelope<{ matches?: unknown[] }>>('/admin/leads/duplicate-check', authToken, params as Record<string, string>);
    const data = (payload.data ?? {}) as { matches?: unknown[] };
    const matches = Array.isArray(data.matches) ? data.matches : [];
    return { matches: matches as { id: number; name: string | null; student_id: string | null; user_email: string | null; phone: string | null; match_via: 'email' | 'phone' | 'both' }[] };
  }

  // Naji UAT 2026-05-13 — admin edit on a payment-schedule row.
  async updateInstallment(
    authToken: string,
    installmentId: string,
    fields: Partial<{
      installment_details: string;
      amount: string;
      payment_mode: string;
      status: string;
      due_date: string;
      paid_date: string;
    }>,
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/student-payments/update', authToken, { installment_id: installmentId, ...fields });
  }

  // Naji 2026-07-06 — holistic schedule editing: add an ad-hoc installment /
  // delete a wrong row, scoped to one enrolment (user_id = users.id, course_id).
  async addInstallment(
    authToken: string,
    fields: {
      user_id: string;
      course_id: string;
      installment_details?: string;
      amount?: string;
      payment_mode?: string;
      status?: string;
      due_date?: string;
      paid_date?: string;
    },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/student-payments/add', authToken, fields);
  }

  async deleteInstallment(authToken: string, installmentId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/student-payments/delete', authToken, { installment_id: installmentId });
  }

  // TTII 2026-10-16 — payment plan for an ADDITIONAL enrolment (a course added
  // after the student's original application), saved to its student_payments
  // rows. Admin/Subadmin only.
  async getEnrolmentFeePlan(authToken: string, enrolId: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/students/enrolment-fee-plan', authToken, { enrol_id: enrolId });
    return payload.data ?? {};
  }

  async saveEnrolmentFeePlan(authToken: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/students/enrolment-fee-plan/save', authToken, body);
  }

  // TTII 2026-10-17 — cancel the open payment link on an enrolment's own
  // application (refused at Razorpay if it has any payment).
  async cancelEnrolmentPaymentLink(authToken: string, enrolId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/students/enrolment-fee-plan/cancel-link', authToken, { enrol_id: enrolId });
  }

  async loadAssignmentEvaluations(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/assignment/evaluations', authToken);
    return toRecords(payload.data);
  }

  // Naji UAT 2026-05-13 — universal enable/disable toggle for any user.
  async toggleUserStatus(authToken: string, userId: string, enabled: boolean): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/users/toggle-status', authToken, {
      user_id: userId,
      enabled: enabled ? '1' : '0',
    });
  }

  async editStudentInfo(authToken: string, studentId: string, name: string, phone: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/students/edit', authToken, { id: studentId, name, phone });
  }

  // Full edit (used by ViewStudentPage). Backend accepts each field
  // optionally and only updates the keys that are present.
  async updateStudentFull(
    authToken: string,
    studentId: string,
    fields: Partial<{
      name: string;
      phone: string;
      user_email: string;
      date_of_birth: string;
      gender: string;
      nationality: string;
      marital_status: string;
      father_name: string;
      mother_name: string;
      guardian_name: string;
      aadhar_no: string;
      passport_no: string;
      whatsapp_no: string;
      country: string;
      state: string;
      city: string;
      address: string;
      native_address: string;
      profile_picture: string;
      country_code: string;
      alternate_phone: string;
      status: string;
      highest_qualification: string;
      specialization: string;
      institution_name: string;
      year_of_passing: string;
      percentage_or_grade: string;
      employment_status: string;
      current_occupation: string;
      experience_years: string;
      // Naji 2026-05-05 — application-captured fields the Edit form
      // now exposes so they round-trip back to the applications row.
      age: string;
      emergency_name: string;
      emergency_relation: string;
      emergency_phone: string;
      biography: string;
      learning_disabilities: string;
      accessibility_needs: string;
      // Naji 2026-05-11 — enrolment / pipeline / fee fields the Edit form
      // also exposes. Listing them explicitly so the contract matches the
      // route handler's destructured payload and TS doesn't quietly drop
      // any of them via excess-property checks.
      course_id: string;
      offering_id: string;
      certificate_combination_id: string;
      mode_of_study: string;
      preferred_language: string;
      pipeline: string;
      pipeline_user: string;
      lead_source: string;
      reference_student_id: string;
      registration_fee: string;
      gst_percent: string;
      gst_applicability: string;
      final_course_fee: string;
      discount: string;
      discount_type: string;
      installment_plan: string;
      documents: string;
    }>,
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/students/edit', authToken, { id: studentId, ...fields });
  }

  async deleteStudent(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/students/delete', authToken, { id });
  }

  async loadBatchStudents(authToken: string, batchId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/batch/students', authToken, { batch_id: batchId });
    return toRecords(payload.data);
  }

  // ─── Phase D: Centres Feature ─────────────────────────────────────────────

  // Returns `data` ({ centre, course_plans }). It used to return the whole
  // envelope while its callers read `.centre`, so View always said "Centre not
  // found" and Edit never pre-filled.
  async getCentre(authToken: string, id: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/centres/get', authToken, { id });
    return asRecord(payload.data) ?? {};
  }

  // ─── Centres v2 (Naji 2026-10-22): Centre Directory dialog + Profile 360 ───
  // Admin/Subadmin-only routes (centre-profile-routes.ts). Reads throw an
  // ApiError on a refusal; writes resolve to { ok, message, data } so a
  // refused save can show its field errors.

  async loadCentreProfile(authToken: string, id: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/centres/profile', authToken, { id });
    return asRecord(payload.data) ?? {};
  }

  async loadNextCentreCode(authToken: string): Promise<string> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/centres/next_code', authToken);
    const code = asRecord(payload.data)?.code;
    return typeof code === 'string' ? code : '';
  }

  private async centreWrite(path: string, authToken: string, body: Record<string, unknown>): Promise<CentreWriteResult> {
    try {
      const payload = await this.post<LegacyEnvelope<unknown>>(path, authToken, body);
      return { ok: true, message: payload.message ?? 'Saved.', data: asRecord(payload.data) ?? {} };
    } catch (error: unknown) {
      const refused = error instanceof ApiError ? asRecord(error.payload) : null;
      if (refused && refused.status === 0) {
        return { ok: false, message: error instanceof Error ? error.message : 'Request failed.', data: asRecord(refused.data) ?? {} };
      }
      throw error;
    }
  }

  async saveCentre(authToken: string, body: Record<string, unknown>): Promise<CentreWriteResult> {
    return this.centreWrite('/admin/centres/save', authToken, body);
  }

  async setCentreStatus(authToken: string, id: string, status: 'active' | 'inactive'): Promise<CentreWriteResult> {
    return this.centreWrite('/admin/centres/status', authToken, { id, status });
  }

  async addCentreDocument(authToken: string, input: { centreId: string; title: string; fileUrl: string; docType?: string }): Promise<CentreWriteResult> {
    return this.centreWrite('/admin/centres/documents/add', authToken, {
      centre_id: input.centreId,
      title: input.title,
      file_url: input.fileUrl,
      ...(input.docType ? { doc_type: input.docType } : {}),
    });
  }

  async deleteCentreDocument(authToken: string, id: string, centreId: string): Promise<CentreWriteResult> {
    return this.centreWrite('/admin/centres/documents/delete', authToken, { id, centre_id: centreId });
  }

  async loadCentreCourseOptions(authToken: string): Promise<Array<{ id: string; title: string }>> {
    const payload = await this.get<LegacyEnvelope<{ courses?: unknown }>>('/admin/centres/course_options', authToken);
    const rows = Array.isArray(payload.data?.courses) ? (payload.data.courses as unknown[]) : [];
    return rows.flatMap((r) => {
      const rec = asRecord(r);
      return rec ? [{ id: asString(rec.id), title: asString(rec.title) }] : [];
    });
  }

  async saveCentreCoursePlan(
    authToken: string,
    input: { id?: string; centreId: string; courseId: string; fee: string; start: string; end: string },
  ): Promise<CentreWriteResult> {
    return this.centreWrite('/admin/centres/course_plan/save', authToken, {
      ...(input.id ? { id: input.id } : {}),
      centre_id: input.centreId,
      course_id: input.courseId,
      assigned_amount: input.fee,
      start_date: input.start,
      end_date: input.end,
    });
  }

  async deleteCentreCoursePlan(authToken: string, id: string, centreId: string): Promise<CentreWriteResult> {
    return this.centreWrite('/admin/centres/course_plan/delete', authToken, { id, centre_id: centreId });
  }

  async setCentreLogo(authToken: string, centreId: string, url: string): Promise<CentreWriteResult> {
    return this.centreWrite('/admin/centres/logo', authToken, { centre_id: centreId, url });
  }

  async editCentre(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/centres/edit', authToken, { id, ...input });
  }

  async deleteCentre(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/centres/delete', authToken, { id });
  }

  async approveFundRequest(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/centres/fund_request/approve', authToken, { id });
  }

  async rejectFundRequest(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/centres/fund_request/reject', authToken, { id });
  }

  async getCohortDetail(authToken: string, id: string): Promise<Record<string, unknown>> {
    const payload = await this.get<Record<string, unknown>>('/admin/cohorts/view', authToken, { id });
    return payload;
  }

  async loadLiveSessionAttendance(authToken: string, liveClassId: string): Promise<Record<string, unknown>> {
    const payload = await this.get<Record<string, unknown>>('/admin/live_classes/attendance', authToken, { id: liveClassId });
    return payload;
  }

  /**
   * Mints a short-lived (1 hr) signed URL for a live session's recording
   * stored in our private Spaces bucket. Throws if no recording has been
   * synced yet or if the session doesn't exist.
   */
  async getLiveSessionRecordingSignedUrl(authToken: string, liveClassId: string): Promise<string> {
    const response = await this.get<Record<string, unknown>>(
      '/admin/live_classes/recording-signed-url',
      authToken,
      { id: liveClassId },
    );
    const data = response.data as { url?: string } | undefined;
    if (!data?.url) {
      const message = typeof response.message === 'string' && response.message.trim() !== ''
        ? response.message
        : 'Recording not available';
      throw new Error(message);
    }
    return data.url;
  }

  // ── Ainvox browser dialer (talk in the dashboard, no login) ───────
  // Returns a pre-authenticated iframe URL so the widget opens already
  // logged in (server mints short-lived tokens from the account creds).
  async getDialerIframeUrl(authToken: string): Promise<string> {
    const payload = await this.post<LegacyEnvelope<{ iframeUrl: string }>>('/admin/calls/dialer-token', authToken, {});
    const url = payload.data?.iframeUrl;
    if (!url) {
      throw new Error(typeof payload.message === 'string' && payload.message ? payload.message : 'Could not open the dialer.');
    }
    return url;
  }

  // ── Ainvox click-to-call (server-side phone fallback) ─────────────
  // Rings the admin's callback phone, then connects + records the student.
  async startServerCall(authToken: string, studentPhone: string, agentPhone?: string): Promise<{ uuid: string | null }> {
    const payload = await this.post<LegacyEnvelope<{ uuid: string | null }>>(
      '/admin/calls/create',
      authToken,
      { studentPhone, ...(agentPhone ? { agentPhone } : {}) },
    );
    if (!payload.data) {
      throw new Error(typeof payload.message === 'string' && payload.message ? payload.message : 'Could not start the call.');
    }
    return payload.data;
  }

  // ── Ainvox call history ───────────────────────────────────────────
  // Pull a student's call log (filtered by their phone, +E.164) from Ainvox
  // via our server-side proxy. Empty/inert until AINVOX_PROVIDER=ainvox.
  async getStudentCallLogs(authToken: string, phone: string): Promise<AdminCallLogPage> {
    // Cache-bust: a recording finalises a short time after the call ends, so a
    // browser-cached call-log response can miss a recording that now exists.
    // A unique param forces a fresh fetch each time (the server ignores it).
    const payload = await this.get<LegacyEnvelope<AdminCallLogPage>>('/admin/calls/log', authToken, {
      phone,
      _t: String(Date.now()),
    });
    return payload.data ?? { pageNumber: 1, perPage: 20, totalRows: null, data: [] };
  }

  // Direct URL for an <audio> element. The auth token rides in the query so
  // the browser can stream it; the server proxies the file from Ainvox with
  // Basic Auth (the Ainvox secret never reaches the browser).
  getCallRecordingUrl(authToken: string, recordingPath: string): string {
    const base = this.apiClient.getBaseUrl();
    return `${base}admin/calls/recording?path=${encodeURIComponent(recordingPath)}&auth_token=${encodeURIComponent(authToken)}`;
  }

  async deleteResource(authToken: string, id: string, type: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/resources/delete', authToken, { id, type });
  }

  async renameResource(authToken: string, id: string, type: string, name: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/resources/rename', authToken, { id, type, name });
  }

  async addTrainingVideo(authToken: string, input: { title: string; category?: string | undefined; video_type?: string | undefined; video_url?: string | undefined; thumbnail?: string | undefined; description?: string | undefined }): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/training_videos/add', authToken, input);
  }

  async editTrainingVideo(authToken: string, id: string, input: { title: string; category?: string | undefined; video_type?: string | undefined; video_url?: string | undefined; thumbnail?: string | undefined; description?: string | undefined }): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/training_videos/edit', authToken, { id, ...input });
  }

  async deleteTrainingVideo(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/training_videos/delete', authToken, { id });
  }

  // ── Course Admin CRUD ─────────────────────────────────────────────

  async listCoursesAdmin(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/course/index', authToken);
    return toRecords(payload.data);
  }

  async getCourse(authToken: string, id: string): Promise<Record<string, unknown> | null> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/course/get', authToken, { id });
    return asRecord(payload.data);
  }

  async createCourse(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/add', authToken, input);
  }

  async updateCourse(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/edit', authToken, { id, ...input });
  }

  async archiveCourse(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/archive', authToken, { id });
  }

  async loadCategories(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/category/index', authToken);
    return toRecords(payload.data);
  }

  // ── Subject Admin CRUD ────────────────────────────────────────────

  async listCourseSubjects(authToken: string, courseId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/course/subjects', authToken, { course_id: courseId });
    return toRecords(payload.data);
  }

  async listAllSubjects(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/course/subjects/all', authToken);
    return toRecords(payload.data);
  }

  async addSubject(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/subjects/add', authToken, input);
  }

  async editSubject(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/subjects/edit', authToken, { id, ...input });
  }

  async deleteSubject(authToken: string, id: string, courseId?: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/subjects/delete', authToken, { id, course_id: courseId });
  }

  async linkSubjectToCourse(authToken: string, courseId: string, subjectId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/subjects/link', authToken, { course_id: courseId, subject_id: subjectId });
  }

  async unlinkSubjectFromCourse(authToken: string, courseId: string, subjectId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/subjects/unlink', authToken, { course_id: courseId, subject_id: subjectId });
  }

  // ── Program Admin CRUD ───────────────────────────────────────────

  async listPrograms(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/programs', authToken);
    return toRecords(payload.data);
  }

  async getProgram(authToken: string, id: string): Promise<Record<string, unknown> | null> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/programs/get', authToken, { id });
    return payload.data as Record<string, unknown> | null;
  }

  async createProgram(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/programs/add', authToken, input);
  }

  async updateProgram(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/programs/edit', authToken, { id, ...input });
  }

  async deleteProgram(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/programs/delete', authToken, { id });
  }

  async listProgramCourses(authToken: string, programId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/programs/courses', authToken, { program_id: programId });
    return toRecords(payload.data);
  }

  async addCourseToProgram(authToken: string, programId: string, courseId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/programs/courses/add', authToken, { program_id: programId, course_id: courseId });
  }

  async removeCourseFromProgram(authToken: string, programId: string, courseId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/programs/courses/remove', authToken, { program_id: programId, course_id: courseId });
  }

  // ── Offering Admin CRUD ──────────────────────────────────────────

  async listOfferings(authToken: string, filters?: Record<string, string>): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/offerings', authToken, filters);
    return toRecords(payload.data);
  }

  async getOffering(authToken: string, id: string): Promise<Record<string, unknown> | null> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/offerings/get', authToken, { id });
    return payload.data as Record<string, unknown> | null;
  }

  async createOffering(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/offerings/add', authToken, input);
  }

  async updateOffering(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/offerings/edit', authToken, { id, ...input });
  }

  async deleteOffering(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/offerings/delete', authToken, { id });
  }

  // ── Lead → Enrolment workflow (Naji 2026-05-05) ────────────────
  async addLead(
    authToken: string,
    input: {
      name: string;
      email: string;
      phone: string;
      country_code?: string | undefined;
      course_id: string;
      offering_id?: string | undefined;
      combination_id?: string | undefined;
      source?: string | undefined;
    },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/leads/add', authToken, input);
  }

  async editLead(
    authToken: string,
    id: string,
    input: {
      name: string;
      email: string;
      phone: string;
      country_code?: string | undefined;
      course_id: string;
      offering_id?: string | undefined;
      combination_id?: string | undefined;
      source?: string | undefined;
    },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/leads/edit', authToken, { id, ...input });
  }

  async listLeads(
    authToken: string,
    filters?: { stage?: string; course_id?: string; search?: string },
  ): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/leads/list', authToken, filters);
    return toRecords(payload.data);
  }

  // Naji 2026-05-09 — Lead History tab.
  async listApplicationEvents(authToken: string, applicationId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>(
      `/admin/applications/${applicationId}/events`,
      authToken,
    );
    return toRecords(payload.data);
  }

  async counsellorApproveApplication(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/counsellor-approve', authToken, { id });
  }

  async adminApproveApplication(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/admin-approve', authToken, { id });
  }

  // Naji UAT 2026-05-31 — toggle an application verification key
  // ("basic" / "qualification" / "documents" / "doc:<index>").
  async setApplicationVerification(
    authToken: string,
    id: string,
    key: string,
    verified: boolean,
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/verify', authToken, { id, key, verified });
  }

  async rejectApplication(authToken: string, id: string, reason: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/reject', authToken, { id, reason });
  }

  /**
   * Online payment link for instalment 2+ (the Registration Fee Balance row
   * onward). The registration row itself still goes through
   * generatePaymentLink, which owns the plan + stage transition.
   */
  async generateInstalmentPaymentLink(
    authToken: string,
    id: string,
    instalmentIndex: number,
    expiresInDays = 7,
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/instalment_payment_link', authToken, {
      id,
      instalment_index: instalmentIndex,
      expires_in_days: expiresInDays,
    });
  }

  /**
   * Undo a rejection. Omit `stage` to let the server restore the stage the
   * application was rejected from (or derive a safe one for older rejections).
   */
  async reopenApplication(authToken: string, id: string, stage?: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/reopen', authToken, { id, stage: stage ?? '' });
  }

  async generatePaymentLink(
    authToken: string,
    input: {
      id: string;
      mode: 'full' | 'installment';
      total_amount_minor: number;
      registration_fee_minor?: number;
      installments?: Array<{ label: string; amount_minor: number; due_date: string }>;
      // Ad-hoc discount lines entered in the dialog, persisted into the
      // payment_plan JSON for the audit trail. Amounts are NOT re-applied by
      // the backend — the request amounts are already net of these discounts.
      additional_discounts?: Array<{ description: string; amount: number }>;
      expires_in_days?: number;
    },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/payment-link/generate', authToken, input);
  }

  async savePaymentPlan(
    authToken: string,
    input: {
      id: string;
      mode: 'full' | 'installment';
      total_amount_minor: number;
      registration_fee_minor?: number;
      installments?: Array<{ label: string; amount_minor: number; due_date: string }>;
      // See generatePaymentLink — same audit-trail discount lines.
      additional_discounts?: Array<{ description: string; amount: number }>;
    },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/payment-plan/save', authToken, input);
  }

  async markApplicationPaid(
    authToken: string,
    id: string,
    input?: { mode?: string; reference?: string; receipt_url?: string; note?: string; amount?: number; paidDate?: string; installmentIndex?: number },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/mark-paid', authToken, {
      id,
      mode: input?.mode ?? '',
      reference: input?.reference ?? '',
      receipt_url: input?.receipt_url ?? '',
      note: input?.note ?? '',
      // Actual amount received (rupees). Omitted when not supplied so the
      // server keeps its total fallback for older flows.
      ...(input?.amount != null && input.amount > 0 ? { amount: input.amount } : {}),
      // Date the payment was received (YYYY-MM-DD).
      ...(input?.paidDate ? { paid_date: input.paidDate } : {}),
      // Which instalment (0 = registration). Strict one-by-one gating server-side.
      ...(input?.installmentIndex != null && input.installmentIndex > 0 ? { installment_index: input.installmentIndex } : {}),
    });
  }

  async generateApplicationFormLink(authToken: string, id: string, expiresInDays?: number): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/applications/form-link/generate', authToken, {
      id,
      expires_in_days: expiresInDays ?? 7,
    });
  }

  // ── File Upload ────────────────────────────────────────────────

  async uploadFile(authToken: string, file: File): Promise<{ key: string; url: string }> {
    // The token has to ride in the URL query (not the multipart body): the
    // server's auth middleware can't see body fields on multipart requests
    // because @fastify/multipart isn't configured with attachFieldsToBody.
    const formData = new FormData();
    formData.append('file', file);
    const url = `${this.apiClient.getBaseUrl()}admin/upload?auth_token=${encodeURIComponent(authToken)}`;
    const response = await fetch(url, {
      method: 'POST',
      body: formData,
    });
    // A too-large upload is rejected by nginx (413) with an HTML body, so a blind
    // response.json() throws the cryptic "Unexpected token '<'". Detect non-JSON
    // / error responses and surface a clear, actionable message instead.
    const contentType = response.headers.get('content-type') ?? '';
    if (!response.ok || !contentType.includes('application/json')) {
      if (response.status === 413) {
        throw new Error('File is too large to upload (max 200 MB). Please compress it or split it into smaller files.');
      }
      throw new Error(`Upload failed (${response.status}). The file may be too large or the server rejected it.`);
    }
    const payload = (await response.json()) as Record<string, unknown>;
    if (!payload || payload.status !== 1) {
      throw new Error((payload?.message as string) || 'Upload failed');
    }
    return payload.data as { key: string; url: string };
  }

  // ── Credential Manager: Delivery / Scans / Notifications / Dashboard / Reports ──
  // (credential-delivery builder). Reads throw on a refusal; writes resolve to
  // { ok, message, data } so a dialog can show why it was refused.

  private async credWrite<T = Record<string, unknown>>(path: string, authToken: string, body: Record<string, unknown>): Promise<CredDeliveryResult<T>> {
    try {
      const payload = await this.post<LegacyEnvelope<unknown>>(path, authToken, body);
      return { ok: true, message: payload.message ?? 'Saved.', data: (asRecord(payload.data) ?? {}) as T };
    } catch (error: unknown) {
      const refused = error instanceof ApiError ? asRecord(error.payload) : null;
      if (refused && refused.status === 0) {
        return { ok: false, message: error instanceof Error ? error.message : 'Request failed.', data: (asRecord(refused.data) ?? {}) as T };
      }
      throw error;
    }
  }

  private async credRead<T>(path: string, authToken: string, query?: Record<string, QueryValue>): Promise<T & { message: string }> {
    const payload = await this.get<LegacyEnvelope<unknown>>(path, authToken, query);
    return { ...((asRecord(payload.data) ?? {}) as T), message: payload.message === 'success' ? '' : payload.message ?? '' };
  }

  /** The caller's five credential switches (settings builder's endpoint). */
  async credMyPermissions(authToken: string): Promise<Record<string, boolean>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/credentials/me/permissions', authToken);
    const d = asRecord(payload.data) ?? {};
    return { access: d.access === true, revoke: d.revoke === true, override: d.override === true, settings: d.settings === true, reports: d.reports === true };
  }

  async credDeliveryOverview(authToken: string): Promise<CredDeliveryOverview> {
    return this.credRead<CredDeliveryOverview>('/admin/credentials/delivery/overview', authToken);
  }

  async credPrintItems(authToken: string, itemIds: number[], serials: Record<string, string>): Promise<CredDeliveryResult> {
    return this.credWrite('/admin/credentials/delivery/print', authToken, { item_ids: itemIds, serials });
  }

  async credCreateBatch(authToken: string, input: {
    itemIds: number[]; type: string; centreId: number; address: string; courierId: number; awbNo: string;
  }): Promise<CredDeliveryResult<{ id?: number; batchNo?: string }>> {
    return this.credWrite('/admin/credentials/delivery/batches/create', authToken, {
      item_ids: input.itemIds, type: input.type, centre_id: input.centreId, address: input.address, courier_id: input.courierId, awb_no: input.awbNo,
    });
  }

  async credBatchDetail(authToken: string, id: number): Promise<CredBatchDetail> {
    return this.credRead<CredBatchDetail>(`/admin/credentials/delivery/batches/${id}`, authToken);
  }

  async credGeneratePackingList(authToken: string, id: number): Promise<CredDeliveryResult> {
    return this.credWrite(`/admin/credentials/delivery/batches/${id}/packing-list`, authToken, {});
  }

  async credDispatchBatch(authToken: string, id: number): Promise<CredDeliveryResult> {
    return this.credWrite(`/admin/credentials/delivery/batches/${id}/dispatch`, authToken, {});
  }

  async credUpdateItem(authToken: string, id: number, input: { status: string; receiverName: string; proofKey: string; remarks: string }): Promise<CredDeliveryResult> {
    return this.credWrite(`/admin/credentials/delivery/items/${id}/update`, authToken, {
      status: input.status, receiver_name: input.receiverName, proof_key: input.proofKey, remarks: input.remarks,
    });
  }

  async credDuplicateItem(authToken: string, id: number, reason: string): Promise<CredDeliveryResult> {
    return this.credWrite(`/admin/credentials/delivery/items/${id}/duplicate`, authToken, { reason });
  }

  /** A short-lived signed link: packing list, proof file or a document PDF. */
  async credSignedUrl(authToken: string, kind: 'packing-list' | 'proof' | 'document', id: number): Promise<string> {
    const path = kind === 'packing-list' ? `/admin/credentials/delivery/batches/${id}/packing-list`
      : kind === 'proof' ? `/admin/credentials/delivery/items/${id}/proof` : `/admin/credentials/delivery/documents/${id}/file`;
    const payload = await this.get<LegacyEnvelope<unknown>>(path, authToken);
    const url = asRecord(payload.data)?.url;
    if (typeof url !== 'string' || !url) throw new Error('The file is not available.');
    return url;
  }

  async credUploadProof(authToken: string, file: File): Promise<{ key: string; name: string }> {
    const formData = new FormData();
    formData.append('file', file);
    const response = await fetch(`${this.apiClient.getBaseUrl()}admin/credentials/delivery/proof?auth_token=${encodeURIComponent(authToken)}`, { method: 'POST', body: formData });
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!payload || payload.status !== 1) throw new Error(typeof payload?.message === 'string' ? payload.message : `Upload failed (${response.status}).`);
    const data = asRecord(payload.data) ?? {};
    return { key: typeof data.key === 'string' ? data.key : '', name: typeof data.name === 'string' ? data.name : file.name };
  }

  async credScans(authToken: string, range: { from?: string; to?: string } = {}): Promise<CredScansOverview> {
    return this.credRead<CredScansOverview>('/admin/credentials/scans', authToken, {
      ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}),
    });
  }

  async credReviewAlert(authToken: string, id: number, note: string): Promise<CredDeliveryResult> {
    return this.credWrite(`/admin/credentials/scans/alerts/${id}/review`, authToken, { note });
  }

  async credNotifications(authToken: string): Promise<CredNoticeFeed> {
    return this.credRead<CredNoticeFeed>('/admin/credentials/notifications', authToken);
  }

  async credMarkNoticesRead(authToken: string, ids: number[] | 'all'): Promise<void> {
    await this.credWrite('/admin/credentials/notifications/read', authToken, ids === 'all' ? { all: true } : { ids });
  }

  async credDashboard(authToken: string): Promise<CredDashboardData> {
    return this.credRead<CredDashboardData>('/admin/credentials/dashboard', authToken);
  }

  async credReport(authToken: string, key: string, range: { from?: string; to?: string } = {}): Promise<CredReportData> {
    return this.credRead<CredReportData>(`/admin/credentials/reports/${key}`, authToken, {
      ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}),
    });
  }

  /** Row count of every report (one request), for the Reports tab chips. */
  async credReportCounts(authToken: string, range: { from?: string; to?: string } = {}): Promise<Record<string, number>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/credentials/reports/counts', authToken, {
      ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}),
    });
    const counts = asRecord(asRecord(payload.data)?.counts) ?? {};
    return Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Number(v) || 0]));
  }

  // ── Completion Policies & Certificates ──────────────────────────

  async listCompletionPolicies(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/completion-policies', authToken);
    return toRecords(payload.data);
  }

  async createCompletionPolicy(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/completion-policies/add', authToken, input);
  }

  async updateCompletionPolicy(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/completion-policies/edit', authToken, { id, ...input });
  }

  async deleteCompletionPolicy(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/completion-policies/delete', authToken, { id });
  }

  async listCertificateTemplates(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/certificate-templates', authToken);
    return toRecords(payload.data);
  }

  async createCertificateTemplate(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/certificate-templates/add', authToken, input);
  }

  async updateCertificateTemplate(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/certificate-templates/edit', authToken, { id, ...input });
  }

  async deleteCertificateTemplate(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/certificate-templates/delete', authToken, { id });
  }

  async listCertificates(authToken: string, filters?: Record<string, string>): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/certificates', authToken, filters);
    return toRecords(payload.data);
  }

  async issueCertificate(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/certificates/issue', authToken, input);
  }

  async revokeCertificate(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/certificates/revoke', authToken, { id });
  }

  // ── Fee Management ───────────────────────────────────────────────

  async listCourseFeeStructure(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/fee_management/course_fee_structure', authToken);
    return toRecords(payload.data);
  }

  async listFeeSummary(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/fee_management/fee_summary', authToken);
    return toRecords(payload.data);
  }

  // ── Cohort Announcements ─────────────────────────────────────────

  async listAnnouncements(authToken: string, filters?: Record<string, string>): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/announcements', authToken, filters);
    return toRecords(payload.data);
  }

  async getAnnouncement(authToken: string, id: string): Promise<Record<string, unknown> | null> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>(`/admin/announcements/${id}`, authToken);
    return payload.data ?? null;
  }

  async createAnnouncement(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/announcements', authToken, input);
  }

  async updateAnnouncement(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/announcements/${id}/update`, authToken, input);
  }

  async deleteAnnouncement(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/announcements/${id}/delete`, authToken, {});
  }

  // ── Offering Certificate Packages ────────────────────────────────

  async listOfferingPackages(authToken: string, offeringId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>(`/admin/offerings/${offeringId}/packages`, authToken);
    return toRecords(payload.data);
  }

  async addOfferingPackage(authToken: string, offeringId: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/offerings/${offeringId}/packages/add`, authToken, input);
  }

  async updateOfferingPackage(authToken: string, packageId: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/offering_packages/${packageId}/update`, authToken, input);
  }

  async deleteOfferingPackage(authToken: string, packageId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/offering_packages/${packageId}/delete`, authToken, {});
  }

  // ── Certification Partners ───────────────────────────────────────

  async listCertificationPartners(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/certification_partners', authToken);
    return toRecords(payload.data);
  }

  // Naji UAT 2026-05-22 — Partner View detail page (header + courses + students + liability).
  async getCertificationPartnerDetail(authToken: string, id: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>(`/admin/certification_partners/${id}/detail`, authToken);
    return payload.data ?? {};
  }

  async createCertificationPartner(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/certification_partners', authToken, input);
  }

  async updateCertificationPartner(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/certification_partners/${id}/update`, authToken, input);
  }

  async deleteCertificationPartner(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/certification_partners/${id}/delete`, authToken, {});
  }

  // ── Document Types (settings) + per-course required docs ────────

  async listDocumentTypes(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/settings/document-types', authToken);
    return toRecords(payload.data);
  }

  async createDocumentType(authToken: string, label: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/settings/document-types', authToken, { label });
  }

  async updateDocumentType(authToken: string, id: string, label: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/settings/document-types/${id}/update`, authToken, { label });
  }

  async deleteDocumentType(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/settings/document-types/${id}/delete`, authToken, {});
  }

  async listCourseRequiredDocuments(authToken: string, courseId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>(`/admin/courses/${courseId}/required-documents`, authToken);
    return toRecords(payload.data);
  }

  async setCourseRequiredDocuments(authToken: string, courseId: string, documentTypeIds: string[]): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/courses/${courseId}/required-documents`, authToken, {
      document_type_ids: documentTypeIds,
    });
  }

  // ── Certificate Combinations ─────────────────────────────────────

  async listCertificateCombinations(
    authToken: string,
    filters?: { course_id?: string; status?: string },
  ): Promise<Record<string, unknown>[]> {
    const query: Record<string, string> = {};
    if (filters?.course_id) query.course_id = filters.course_id;
    if (filters?.status) query.status = filters.status;
    const payload = await this.get<LegacyEnvelope<unknown[]>>(
      '/admin/certificate_combinations',
      authToken,
      Object.keys(query).length ? query : undefined,
    );
    return toRecords(payload.data);
  }

  async getCertificateCombination(authToken: string, id: string): Promise<Record<string, unknown> | null> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>(
      `/admin/certificate_combinations/${id}`,
      authToken,
    );
    return payload.data ?? null;
  }

  async createCertificateCombination(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/certificate_combinations', authToken, input);
  }

  async updateCertificateCombination(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/certificate_combinations/${id}/update`, authToken, input);
  }

  async deleteCertificateCombination(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>(`/admin/certificate_combinations/${id}/delete`, authToken, {});
  }

  // ── Content Asset Library ────────────────────────────────────────

  async listContentAssets(authToken: string, filters?: Record<string, string>): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/content-assets', authToken, filters);
    return toRecords(payload.data);
  }

  async getContentAsset(authToken: string, id: string): Promise<Record<string, unknown> | null> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/content-assets/get', authToken, { id });
    return payload.data as Record<string, unknown> | null;
  }

  async createContentAsset(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/content-assets/add', authToken, input);
  }

  async updateContentAsset(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/content-assets/edit', authToken, { id, ...input });
  }

  async deleteContentAsset(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/content-assets/delete', authToken, { id });
  }

  async listLessonAssets(authToken: string, lessonId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/content-assets/lesson', authToken, { lesson_id: lessonId });
    return toRecords(payload.data);
  }

  async linkAssetToLesson(authToken: string, lessonId: string, assetId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/content-assets/lesson/link', authToken, { lesson_id: lessonId, asset_id: assetId });
  }

  async unlinkAssetFromLesson(authToken: string, lessonId: string, assetId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/content-assets/lesson/unlink', authToken, { lesson_id: lessonId, asset_id: assetId });
  }

  // ── Lesson Admin CRUD ─────────────────────────────────────────────

  async listLessonsAdmin(authToken: string, subjectId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/course/lessons', authToken, { subject_id: subjectId });
    return toRecords(payload.data);
  }

  async listAllLessonsAdmin(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/course/lessons/all', authToken);
    return toRecords(payload.data);
  }

  // Lesson-wise courses: lessons attached directly to the course (no subject).
  async listLessonsByCourse(authToken: string, courseId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/course/lessons_by_course', authToken, { course_id: courseId });
    return toRecords(payload.data);
  }

  async addLesson(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/lessons/add', authToken, input);
  }

  async editLesson(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/lessons/edit', authToken, { id, ...input });
  }

  async deleteLesson(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/lessons/delete', authToken, { id });
  }

  async reorderLessons(authToken: string, lessonIds: string[]): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/lessons/reorder', authToken, { lesson_ids: lessonIds });
  }

  // Attach / clone existing lessons + copy existing files (Ishfaq 2026-06-24).
  async listAttachableLessons(authToken: string, excludeCourseId?: string): Promise<Record<string, unknown>[]> {
    const params = excludeCourseId ? { exclude_course_id: excludeCourseId } : undefined;
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/course/lessons/attachable', authToken, params);
    return toRecords(payload.data);
  }

  async cloneLessonInto(authToken: string, sourceLessonId: string, targetCourseId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/lessons/clone-into', authToken, {
      source_lesson_id: sourceLessonId,
      target_course_id: targetCourseId,
    });
  }

  async listAttachableFiles(authToken: string, excludeLessonId?: string): Promise<Record<string, unknown>[]> {
    const params = excludeLessonId ? { exclude_lesson_id: excludeLessonId } : undefined;
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/course/lesson_files/attachable', authToken, params);
    return toRecords(payload.data);
  }

  async copyLessonFileInto(authToken: string, sourceFileId: string, targetLessonId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/lesson_files/copy-into', authToken, {
      source_file_id: sourceFileId,
      target_lesson_id: targetLessonId,
    });
  }

  // ── Subject Detail (manage lessons + their content in one place) ──────

  async loadSubjectContentTree(authToken: string, subjectId: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>(
      '/admin/subjects/content-tree',
      authToken,
      { subject_id: subjectId },
    );
    return payload.data ?? {};
  }

  async reorderLessonContent(authToken: string, lessonId: string, assetIds: string[]): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/content-assets/lesson/reorder', authToken, {
      lesson_id: lessonId,
      asset_ids: assetIds,
    });
  }

  async reorderCourseSubjects(authToken: string, courseId: string, subjectIds: string[]): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/subjects/reorder', authToken, {
      course_id: courseId,
      subject_ids: subjectIds,
    });
  }

  async reorderLessonFiles(authToken: string, lessonId: string, fileIds: string[]): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/lesson_files/reorder', authToken, {
      lesson_id: lessonId,
      file_ids: fileIds,
    });
  }

  // ── Lesson File Admin CRUD ────────────────────────────────────────

  async listLessonFiles(authToken: string, lessonId: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/course/lesson_files', authToken, { lesson_id: lessonId });
    return toRecords(payload.data);
  }

  async addLessonFile(authToken: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/lesson_files/add', authToken, input);
  }

  async editLessonFile(authToken: string, id: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/lesson_files/edit', authToken, { id, ...input });
  }

  /** Title-only rename of a Lesson Builder file; also renames its hidden Content Library copy. */
  async renameLessonFile(authToken: string, id: string, title: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/lesson_files/rename', authToken, { id, title });
  }

  async deleteLessonFile(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/course/lesson_files/delete', authToken, { id });
  }

  // ── Phase F: Payment Actions ──────────────────────────────────

  async upsertStudentDocument(
    authToken: string,
    input: { studentId: string; label: string; file: string },
  ): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/student-documents/upsert', authToken, {
      student_id: input.studentId,
      label: input.label,
      file: input.file,
    });
  }

  async markInstallmentPaid(
    authToken: string,
    installmentId: string,
    extras?: {
      paidDate?: string;
      paymentMode?: string;
      referenceNumber?: string;
      receiptUrl?: string;
    },
  ): Promise<Record<string, unknown>> {
    const payload: Record<string, unknown> = { installment_id: installmentId };
    if (extras?.paidDate) payload.paid_date = extras.paidDate;
    if (extras?.paymentMode) payload.payment_mode = extras.paymentMode;
    if (extras?.referenceNumber) payload.reference_number = extras.referenceNumber;
    if (extras?.receiptUrl) payload.receipt_url = extras.receiptUrl;
    return this.post<Record<string, unknown>>('/admin/fee_management/mark_paid', authToken, payload);
  }

  async sendPaymentReminder(authToken: string, installmentId: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/fee_management/send_reminder', authToken, { installment_id: installmentId });
  }

  // ── Payment Approval (Finance) ────────────────────────────────────────

  async listPaymentApprovals(authToken: string): Promise<Record<string, unknown>[]> {
    const payload = await this.get<LegacyEnvelope<unknown[]>>('/admin/fee_management/payment_approvals', authToken);
    return toRecords(payload.data);
  }

  async approvePayment(authToken: string, id: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/fee_management/payment_approvals/approve', authToken, { id });
  }

  async rejectPayment(authToken: string, id: string, reason: string): Promise<Record<string, unknown>> {
    return this.post<Record<string, unknown>>('/admin/fee_management/payment_approvals/reject', authToken, { id, reason });
  }

  // ═══ Credential Manager: settings + offering fields + permissions (credential-settings builder) ═══
  // Writes answer 200 with status 0 + message when refused; the caller toasts it.

  async loadCredentialPermissions(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/credentials/me/permissions', authToken);
    return asRecord(payload.data) ?? {};
  }

  async loadCredentialSettingsOptions(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/credentials/settings/options', authToken);
    return asRecord(payload.data) ?? {};
  }

  /** category: rule | template | signatory | grading | hold_reason | courier | number_series. Returns { ready, message, rows }. */
  async listCredentialSettings(authToken: string, category: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/credentials/settings/list', authToken, { category });
    return asRecord(payload.data) ?? {};
  }

  async saveCredentialSetting(authToken: string, category: string, body: Record<string, unknown>): Promise<{ status: number; message: string; data: Record<string, unknown> }> {
    const payload = await this.post<LegacyEnvelope<unknown> & { status?: number }>('/admin/credentials/settings/save', authToken, { ...body, category });
    return { status: Number(payload.status), message: String(payload.message ?? ''), data: asRecord(payload.data) ?? {} };
  }

  async deleteCredentialSetting(authToken: string, category: string, id: number): Promise<{ status: number; message: string }> {
    const payload = await this.post<LegacyEnvelope<unknown> & { status?: number }>('/admin/credentials/settings/delete', authToken, { category, id });
    return { status: Number(payload.status), message: String(payload.message ?? '') };
  }

  async listCredentialSettingsAudit(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/credentials/settings/audit', authToken);
    return asRecord(payload.data) ?? {};
  }

  /** PNG/JPG up to 5 MB, stored privately. Returns the storage key. */
  async uploadCredentialSettingImage(authToken: string, kind: 'background' | 'signature', file: File): Promise<{ key: string; name: string }> {
    const formData = new FormData();
    formData.append('file', file);
    const url = `${this.apiClient.getBaseUrl()}admin/credentials/settings/upload?kind=${kind}&auth_token=${encodeURIComponent(authToken)}`;
    const response = await fetch(url, { method: 'POST', body: formData });
    const contentType = response.headers.get('content-type') ?? '';
    if (!response.ok || !contentType.includes('application/json')) {
      throw new Error(response.status === 413 ? 'Choose a PNG or JPG image under 5 MB' : `Upload failed (${response.status}). Please try again.`);
    }
    const payload = (await response.json()) as Record<string, unknown>;
    const data = asRecord(payload.data) ?? {};
    if (payload.status !== 1 || typeof data.key !== 'string') {
      throw new Error(typeof payload.message === 'string' && payload.message ? payload.message : 'Upload failed');
    }
    return { key: data.key, name: typeof data.name === 'string' ? data.name : file.name };
  }

  /** A short-lived signed URL for a private settings image (empty when unavailable). */
  async credentialSettingFileUrl(authToken: string, key: string): Promise<string> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/credentials/settings/file_url', authToken, { key });
    const url = asRecord(payload.data)?.url;
    return typeof url === 'string' ? url : '';
  }

  /** A SAMPLE PDF of a built-in TTII design (fake data). Fetched, not linked: the route needs the auth token. */
  async credentialBuiltInSamplePdf(authToken: string, id: string): Promise<Blob> {
    const url = new URL('admin/credentials/settings/builtin_sample', this.apiClient.getBaseUrl());
    url.searchParams.set('id', id);
    url.searchParams.set('auth_token', authToken);
    const response = await fetch(url);
    if (!response.ok || !(response.headers.get('content-type') ?? '').includes('application/pdf')) {
      let message = 'The sample could not be loaded.';
      try {
        const body = (await response.json()) as { message?: unknown };
        if (typeof body.message === 'string' && body.message) message = body.message;
      } catch { /* keep the default message */ }
      throw new Error(message);
    }
    return response.blob();
  }

  /** { ready, message, settings: { overdueDays, readyDays, centreModes } } */
  async loadCredentialDeliverySettings(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/credentials/settings/delivery', authToken);
    return asRecord(payload.data) ?? {};
  }

  async saveCredentialDeliverySettings(authToken: string, body: { overdue_days: number; ready_days: number; ready_not_issued_days?: number; centre_modes: Record<string, string> }): Promise<{ status: number; message: string }> {
    const payload = await this.post<LegacyEnvelope<unknown> & { status?: number }>('/admin/credentials/settings/delivery', authToken, body);
    return { status: Number(payload.status), message: String(payload.message ?? '') };
  }

  /** { ready, message, rows: [{ offeringId, defaultDeliveryMode, level }] } */
  async listCredentialOfferingSettings(authToken: string): Promise<Record<string, unknown>> {
    const payload = await this.get<LegacyEnvelope<unknown>>('/admin/credentials/offering-settings', authToken);
    return asRecord(payload.data) ?? {};
  }

  async saveCredentialOfferingSettings(authToken: string, body: { offering_id: number; default_delivery_mode: string; level: string }): Promise<{ status: number; message: string }> {
    const payload = await this.post<LegacyEnvelope<unknown> & { status?: number }>('/admin/credentials/offering-settings/save', authToken, body);
    return { status: Number(payload.status), message: String(payload.message ?? '') };
  }
  // ═══ end Credential Manager: settings ═══

  // ── Credential Manager: Ready + Issued (credential-issue) ──
  // Refusals (HTTP 200, status 0) come back as {ok:false, message}; a missing table sets
  // notSetUp. Real failures (401/403/500) still throw.
  private async credCall<T>(
    run: () => Promise<{ message?: string; data?: T }>,
  ): Promise<CredResult<T>> {
    try {
      const payload = await run();
      return { ok: true, message: payload.message ?? '', data: payload.data ?? null, notSetUp: false };
    } catch (error) {
      if (error instanceof ApiError && error.statusCode < 400) {
        const body = (error.payload ?? {}) as { data?: { notSetUp?: unknown } };
        return {
          ok: false,
          message: error.message,
          data: null,
          notSetUp: body.data?.notSetUp === true || error.message.startsWith('The Credential Manager is not set up'),
        };
      }
      throw error;
    }
  }

  async credentialPermissions(authToken: string): Promise<CredentialPermissions> {
    const payload = await this.get<LegacyEnvelope<Record<string, unknown>>>('/admin/credentials/me/permissions', authToken);
    const d = payload.data ?? {};
    return { access: d.access === true, revoke: d.revoke === true, override: d.override === true, settings: d.settings === true, reports: d.reports === true };
  }

  credentialReadyIndex(authToken: string) {
    return this.credCall<ReadyList>(
      () => this.get('/admin/credentials/ready/index', authToken),
    );
  }

  credentialReadyDetail(authToken: string, enrolId: number) {
    return this.credCall<EligibilityDetail>(
      () => this.get('/admin/credentials/ready/detail', authToken, { enrol_id: enrolId }),
    );
  }

  /** kind: place_hold | release_hold | override. */
  credentialReadyAction(authToken: string, kind: 'place_hold' | 'release_hold' | 'override', input: { enrolId: number; reason: string; remarks: string }) {
    return this.credCall<Record<string, unknown>>(
      () => this.post(`/admin/credentials/ready/${kind}`, authToken, { enrol_id: input.enrolId, reason: input.reason, remarks: input.remarks }),
    );
  }

  credentialIssueReadiness(authToken: string) {
    return this.credCall<{ rows: IssueReadinessRow[] }>(
      () => this.get('/admin/credentials/ready/issue-readiness', authToken),
    );
  }

  credentialReadyIssue(authToken: string, enrolIds: number[], docTypes: string[]) {
    return this.credCall<IssueResult>(
      () => this.post('/admin/credentials/ready/issue', authToken, { enrol_ids: enrolIds, doc_types: docTypes }),
    );
  }

  credentialIssuedIndex(authToken: string) {
    return this.credCall<{ rows: IssuedRow[] }>(
      () => this.get('/admin/credentials/issued/index', authToken),
    );
  }

  credentialIssuedDetail(authToken: string, id: number) {
    return this.credCall<IssuedDetail>(
      () => this.get('/admin/credentials/issued/detail', authToken, { id }),
    );
  }

  /** action: duplicate | print | correction | resend | regenerate | revoke | restore. */
  credentialIssuedAction(
    authToken: string,
    action: 'duplicate' | 'print' | 'correction' | 'resend' | 'regenerate' | 'revoke' | 'restore',
    input: { id: number; reason?: string; correctedName?: string },
  ) {
    const body: Record<string, unknown> = { id: input.id };
    if (input.reason !== undefined) body.reason = input.reason;
    if (input.correctedName !== undefined) body.corrected_name = input.correctedName;
    return this.credCall<{ eventId?: number }>(() => this.post(`/admin/credentials/issued/${action}`, authToken, body));
  }

  /** The PDF as a Blob. The route needs the auth token, so this is fetched, not linked.
   *  event = a recorded duplicate event (DUPLICATE mark); log=false skips the Download event. */
  async credentialIssuedPdf(authToken: string, input: { id: number; event?: number; log?: boolean }): Promise<Blob> {
    const url = new URL('admin/credentials/issued/pdf', this.apiClient.getBaseUrl());
    url.searchParams.set('id', String(input.id));
    if (input.event) url.searchParams.set('event', String(input.event));
    if (input.log === false) url.searchParams.set('log', '0');
    url.searchParams.set('auth_token', authToken);
    const response = await fetch(url);
    const type = response.headers.get('content-type') ?? '';
    if (!response.ok || !type.includes('application/pdf')) {
      let message = 'The PDF could not be loaded.';
      try {
        const body = (await response.json()) as { message?: unknown };
        if (typeof body.message === 'string' && body.message) message = body.message;
      } catch { /* keep the default message */ }
      throw new Error(message);
    }
    return response.blob();
  }
  // ── end Credential Manager: Ready + Issued (credential-issue) ──
}
