import type { PrismaClient, Prisma } from '@prisma/client';

import { getPrismaClient } from '../data/prisma-client.js';
import { cohortCourseIdMap } from '../data/cohort-courses.js';
import { env } from '../env.js';
import { appQuizUrl } from './app-quiz-link.js';
import { completionKind, isMaterialKind, isTimedKind, type CompletionKind } from './lesson-file-kind.js';

const DEFAULT_COURSE_BENEFITS = [
  {
    id: 1,
    title: 'Achieve greater focus and inner calm.',
  },
  {
    id: 2,
    title: 'Reduce stress and anxiety through daily practice.',
  },
  {
    id: 3,
    title: 'Improve emotional regulation and self-awareness.',
  },
] as const;

const DATE_FLOOR = '1970-01-01';

function toIntId(id: string | number | null | undefined): number {
  if (typeof id === 'number') return id;
  if (!id) return 0;
  const n = parseInt(String(id), 10);
  return Number.isFinite(n) ? n : 0;
}

function toNullableIntId(id: string | number | null | undefined): number | null {
  if (id === null || id === undefined || id === '') return null;
  if (typeof id === 'number') return id;
  const n = parseInt(String(id), 10);
  return Number.isFinite(n) ? n : null;
}

function idString(id: string | number | null | undefined): string {
  if (id === null || id === undefined) return '';
  return String(id);
}

// Start of today at UTC midnight, derived from LOCAL Y-M-D (server runs IST).
// enrollment_end is @db.Date (stored at UTC midnight), so a `gte` comparison
// against this keeps offerings whose enrollment window ends today.
function startOfTodayUtc(): Date {
  const n = new Date();
  return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate(), 0, 0, 0, 0));
}

function timeColumnToString(value: Date | string | null | undefined): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  // Prisma returns @db.Time(0) values as Date anchored to 1970-01-01 UTC
  const h = String(value.getUTCHours()).padStart(2, '0');
  const m = String(value.getUTCMinutes()).padStart(2, '0');
  const s = String(value.getUTCSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function timeStringToDate(value: string): Date {
  const seconds = (() => {
    const parts = value.trim().split(':').map((s) => Number.parseInt(s, 10));
    if (parts.some((p) => Number.isNaN(p))) return 0;
    if (parts.length === 3) return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0);
    if (parts.length === 2) return (parts[0] ?? 0) * 60 + (parts[1] ?? 0);
    return parts[0] ?? 0;
  })();
  return new Date(seconds * 1000);
}

function toDbNumber(value: unknown): number {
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

function toStringValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'bigint') {
    return String(value);
  }

  return '';
}

function toNullableString(value: unknown): string | null {
  const normalized = toStringValue(value).trim();
  return normalized === '' ? null : normalized;
}

// Ishfaq UAT 2026-05-22 — lesson_files.languages has a json_valid CHECK
// constraint on the MySQL side (legacy PHP LMS quirk). Accept either a
// single string ("English") or an array; write a JSON array string or
// NULL so the DB never rejects the insert.
function toLanguagesJson(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    const cleaned = value
      .map((v) => toStringValue(v).trim())
      .filter((v) => v !== '');
    return cleaned.length === 0 ? null : JSON.stringify(cleaned);
  }
  const normalized = toStringValue(value).trim();
  if (normalized === '') return null;
  // Accept a value already JSON-encoded (e.g. '["English"]') — round-trip
  // through parse+stringify so we never end up with double-encoded strings.
  if (normalized.startsWith('[') && normalized.endsWith(']')) {
    try {
      const parsed = JSON.parse(normalized) as unknown;
      if (Array.isArray(parsed)) {
        const cleaned = parsed.map((v) => toStringValue(v).trim()).filter((v) => v !== '');
        return cleaned.length === 0 ? null : JSON.stringify(cleaned);
      }
    } catch {
      // fall through and treat as a plain string
    }
  }
  return JSON.stringify([normalized]);
}

function stripHtml(input: string): string {
  return input.replace(/<[^>]*>/g, '').trim();
}

function toShortDescription(value: string): string {
  if (value.length <= 60) {
    return value;
  }

  return `${value.slice(0, 60)}...`;
}

/**
 * Title key used to recognise a Content Library row as a mirror of a
 * lesson_files row in the SAME lesson. Case- and whitespace-insensitive because
 * the 2026-04-30 backfill copied titles verbatim while admins have since edited
 * some of them by hand. See getContentAssetFilesForLesson for why the match is
 * on title alone.
 */
function normalizeContentTitle(value: unknown): string {
  return toStringValue(value).trim().toLowerCase().replace(/\s+/g, ' ');
}

function capitalize(value: string): string {
  if (value === '') {
    return value;
  }

  return `${value[0]?.toUpperCase() ?? ''}${value.slice(1)}`;
}

function normalizeAttachmentType(value: string): string {
  if (value === 'url') {
    return 'video';
  }

  return value;
}

function parseTimeToSeconds(value: string): number {
  const normalized = value.trim();
  if (normalized === '') {
    return 0;
  }

  const parts = normalized.split(':').map((segment) => Number.parseInt(segment, 10));
  if (parts.some((segment) => Number.isNaN(segment) || segment < 0)) {
    return 0;
  }

  if (parts.length === 3) {
    return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0);
  }

  if (parts.length === 2) {
    return (parts[0] ?? 0) * 60 + (parts[1] ?? 0);
  }

  if (parts.length === 1) {
    return parts[0] ?? 0;
  }

  return 0;
}

function formatLegacyDate(value: unknown): string {
  const raw = toNullableString(value);
  if (!raw) {
    return '';
  }

  const parsedDate = new Date(raw);
  if (Number.isNaN(parsedDate.getTime())) {
    return '';
  }

  const day = String(parsedDate.getDate()).padStart(2, '0');
  const month = parsedDate.toLocaleString('en-US', { month: 'short' });
  const year = parsedDate.getFullYear();
  return `${day} ${month} ${year}`;
}

function toDateStringOrFallback(value: string | undefined, fallback: string): string {
  if (!value || value.trim() === '') {
    return fallback;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return fallback;
  }

  return parsed.toISOString().slice(0, 10);
}

type RatingRow = { rating: number; rating_count: number };

function toRatingDistribution(rows: RatingRow[]): Record<string, number> {
  const distribution: Record<string, number> = {
    '5_star': 0,
    '4_star': 0,
    '3_star': 0,
    '2_star': 0,
    '1_star': 0,
  };

  const totalReviews = rows.reduce((acc, row) => acc + row.rating_count, 0);
  if (totalReviews <= 0) {
    return distribution;
  }

  for (const row of rows) {
    const rating = Math.trunc(row.rating);
    const count = row.rating_count;
    const percentage = Math.round((count / totalReviews) * 100);

    switch (rating) {
      case 5:
        distribution['5_star'] = percentage;
        break;
      case 4:
        distribution['4_star'] = percentage;
        break;
      case 3:
        distribution['3_star'] = percentage;
        break;
      case 2:
        distribution['2_star'] = percentage;
        break;
      case 1:
        distribution['1_star'] = percentage;
        break;
      default:
        break;
    }
  }

  return distribution;
}

function parseFeatureList(features: string): Array<{ id: number; title: string }> {
  const matches = [...features.matchAll(/<li>(.*?)<\/li>/gis)];
  if (matches.length === 0) {
    return DEFAULT_COURSE_BENEFITS.map((entry) => ({ ...entry }));
  }

  const parsed = matches
    .map((match, index) => {
      const title = stripHtml(match[1] ?? '').trim();
      return {
        id: index + 1,
        title,
      };
    })
    .filter((entry) => entry.title !== '');

  if (parsed.length === 0) {
    return DEFAULT_COURSE_BENEFITS.map((entry) => ({ ...entry }));
  }

  return parsed;
}

function parseWhoShouldEnrol(features: string): unknown[] {
  if (features.trim() === '') {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(features);
    if (Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    // Legacy behavior allows non-JSON features content.
  }

  return [];
}

export interface SaveVideoProgressInput {
  courseId?: string;
  lessonFileId: string;
  lessonDuration: string;
  userProgress: string;
}

export interface SaveMaterialProgressInput {
  courseId: string;
  lessonFileId: string;
  attachmentType: string;
}

export type AdminCourseInput = {
  title: string;
  course_code?: string | undefined;
  short_name?: string | undefined;
  category_id?: string | undefined;
  description?: string | undefined;
  duration?: string | undefined;
  thumbnail?: string | undefined;
  is_free_course?: boolean | undefined;
  price?: number | undefined;
  sale_price?: number | undefined;
  features?: string | undefined;
  label?: string | undefined;
  status?: string | undefined;
  visibility?: string | undefined;
  // QA Correction2 additions — map to existing + new course columns.
  level?: string | undefined;
  version?: string | undefined;
  total_learning_hours?: number | undefined;
  outcomes?: string | undefined;        // learning outcomes
  requirements?: string | undefined;    // prerequisites
  language?: string | undefined;
  // Course hierarchy structure (Naji 2026-06-23): 1 = Subject-wise (default),
  // 2 = Lesson-wise (no subjects). See course.structure_type.
  structure_type?: number | undefined;
  // Marketing tags shown on the student Recommended cards (Best Seller /
  // Trending / New / Recommended / Placement Support). Stored as a JSON array
  // in the otherwise-unused `meta_keywords` column (Naji 2026-06-08).
  tags?: string[] | undefined;
};

export type AdminSubjectInput = {
  course_id: string;
  title: string;
  description?: string | undefined;
  order?: number | undefined;
  subject_id?: string | undefined; // for linking existing subject to course
  // QA Correction2 additions
  subject_code?: string | undefined;
  short_name?: string | undefined;
  subject_type?: string | undefined;  // 'core' | 'elective'
  duration_hours?: number | undefined;
  version?: string | undefined;
  learning_outcomes?: string | undefined;
  skills_covered?: string | undefined;
  assignment_max_marks?: number | undefined;
  assignment_pass_marks?: number | undefined;
  examination_max_marks?: number | undefined;
  examination_pass_marks?: number | undefined;
  project_max_marks?: number | undefined;
  project_pass_marks?: number | undefined;
  viva_max_marks?: number | undefined;
  viva_pass_marks?: number | undefined;
  status?: string | undefined; // 'draft' | 'active' | 'archived'
  // Partner subject whose cohort also unlocks this one. undefined = leave the
  // stored value alone (callers that don't show the field); '' / '0' = clear.
  unlock_with_subject_id?: string | undefined;
};

export type AdminLessonInput = {
  course_id?: string | undefined; // derived from subject when subject-wise; REQUIRED when lesson-wise
  // Optional: omitted/empty for Lesson-wise courses (lesson attaches directly
  // to the course, subject_id NULL). Required for Subject-wise courses.
  subject_id?: string | undefined;
  title: string;
  summary?: string | undefined;
  free?: boolean | undefined;
  order?: number | undefined;
};

export type AdminLessonFileInput = {
  lesson_id: string;
  title?: string | undefined;
  summary?: string | undefined;
  duration?: string | undefined;
  lesson_type?: string | undefined;
  video_url?: string | undefined;
  attachment?: string | undefined;
  audio_file?: string | undefined;
  thumbnail?: string | undefined;
  language?: string | undefined;
  free?: boolean | undefined;
};

export interface LessonMaterialFilter {
  lessonId?: string;
  subjectId?: string;
  courseId?: string;
}

/** Demo student accounts (student_id DEMO-...) used to show the portal to clients. */
export const DEMO_STUDENT_CODE_PREFIX = 'DEMO-';

export function isDemoStudentCode(studentId: string | null | undefined): boolean {
  return typeof studentId === 'string' && studentId.trim().toUpperCase().startsWith(DEMO_STUDENT_CODE_PREFIX);
}

export class ContentService {
  // Production env still has APP_BASE_URL=https://api.teachersindia.in
  // — a host with no DNS record on the new infra. Every URL built with
  // appBaseUrl was 404'ing (PDFs, quiz_link, practice_link, dummy_user
  // image). Rewrite once at construction time so every consumer is
  // safe; toFileUrl also applies the same rewrite for absolute paths
  // already baked into the database. Naji 2026-05-05.
  private readonly appBaseUrl = env.APP_BASE_URL
    .replace(/\/$/, '')
    .replace(/^https?:\/\/api\.teachersindia\.in/i, 'https://lms.teachersindia.in');

  constructor(private readonly prisma: PrismaClient = getPrismaClient()) {}

  private toFileUrl(path: unknown): string {
    const normalized = toNullableString(path);
    if (!normalized) {
      return '';
    }

    // Naji 2026-05-05: production prefixes paths with APP_BASE_URL,
    // which legacy data set to https://api.teachersindia.in — a host
    // that has no DNS record on the new infra. Real uploads are
    // served from https://lms.teachersindia.in/uploads/... Rewrite
    // both absolute legacy URLs AND newly-built URLs through the
    // alive host so PDFs / images render.
    const rewriteDeadHost = (url: string) =>
      url.replace(/^https?:\/\/api\.teachersindia\.in/i, 'https://lms.teachersindia.in');

    if (normalized.startsWith('http://') || normalized.startsWith('https://')) {
      return rewriteDeadHost(normalized);
    }

    return rewriteDeadHost(`${this.appBaseUrl}/${normalized.replace(/^\/+/, '')}`);
  }

  // Signed link to our own quiz page for this student + lesson file, or '' when
  // there is no real student / file id to sign for.
  private quizLinkFor(userId: string, lessonFileId: string): string {
    const userIdInt = toNullableIntId(userId);
    const fileIdInt = toNullableIntId(lessonFileId);
    if (userIdInt === null || userIdInt <= 0 || fileIdInt === null || fileIdInt <= 0) return '';
    return appQuizUrl(userIdInt, fileIdInt);
  }

  /**
   * Subjects + lessons a student will actually find in each course — the same
   * sets the course pages list (TTII 2026-12-25: the app showed "6 Subjects |
   * 0 Lessons" and "27 Subjects" for courses whose lessons sit under shared
   * subjects):
   *   subject-wise (structure_type 1): the active subjects linked in
   *     course_subject, and every lesson filed under them — a PG course that
   *     reuses the Diploma's subjects counts those lessons too;
   *   lesson-wise (structure_type 2): no subjects; the lessons attached straight
   *     to the course (subject_id NULL), exactly what getLessonsForCourse lists.
   * Batched so card lists stay at a fixed number of queries.
   */
  async getCourseCardCounts(
    courseIds: number[],
  ): Promise<Map<number, { subjects: number; lessons: number; structureType: 1 | 2 }>> {
    const ids = [...new Set(courseIds.filter((id) => Number.isInteger(id) && id > 0))];
    const out = new Map<number, { subjects: number; lessons: number; structureType: 1 | 2 }>();
    if (ids.length === 0) return out;

    const [courses, links, directLessonCounts] = await Promise.all([
      this.prisma.course.findMany({ where: { id: { in: ids } }, select: { id: true, structure_type: true } }),
      this.prisma.course_subject.findMany({
        where: { course_id: { in: ids }, deleted_at: null },
        select: { course_id: true, subject_id: true },
      }),
      this.prisma.lesson.groupBy({
        by: ['course_id'],
        where: { course_id: { in: ids }, subject_id: null, deleted_at: null },
        _count: { _all: true },
      }),
    ]);

    const subjectIds = [...new Set(links.map((l) => l.subject_id))];
    const [liveSubjects, lessonsPerSubject] = subjectIds.length > 0
      ? await Promise.all([
          this.prisma.subject.findMany({ where: { id: { in: subjectIds }, deleted_at: null }, select: { id: true } }),
          this.prisma.lesson.groupBy({
            by: ['subject_id'],
            where: { subject_id: { in: subjectIds }, deleted_at: null },
            _count: { _all: true },
          }),
        ])
      : [[], []];

    const live = new Set(liveSubjects.map((s) => s.id));
    const lessonsBySubject = new Map<number, number>();
    for (const row of lessonsPerSubject) {
      if (row.subject_id !== null) lessonsBySubject.set(row.subject_id, row._count._all);
    }
    const directByCourse = new Map<number, number>();
    for (const row of directLessonCounts) {
      if (row.course_id !== null) directByCourse.set(row.course_id, row._count._all);
    }
    const subjectsByCourse = new Map<number, Set<number>>();
    for (const link of links) {
      if (!live.has(link.subject_id)) continue;
      const set = subjectsByCourse.get(link.course_id) ?? new Set<number>();
      set.add(link.subject_id);
      subjectsByCourse.set(link.course_id, set);
    }

    for (const course of courses) {
      const structureType: 1 | 2 = Number(course.structure_type) === 2 ? 2 : 1;
      if (structureType === 2) {
        out.set(course.id, { subjects: 0, lessons: directByCourse.get(course.id) ?? 0, structureType });
        continue;
      }
      const subjects = subjectsByCourse.get(course.id) ?? new Set<number>();
      let lessons = 0;
      for (const subjectId of subjects) lessons += lessonsBySubject.get(subjectId) ?? 0;
      out.set(course.id, { subjects: subjects.size, lessons, structureType });
    }
    return out;
  }

  /**
   * Quiz lesson files a student can reach in these courses — the lessons
   * counted by getCourseCardCounts, filtered to attachment_type 'quiz'.
   */
  async getQuizLessonFileIdsForCourses(courseIds: number[]): Promise<number[]> {
    const ids = [...new Set(courseIds.filter((id) => Number.isInteger(id) && id > 0))];
    if (ids.length === 0) return [];
    const courses = await this.prisma.course.findMany({
      where: { id: { in: ids } },
      select: { id: true, structure_type: true },
    });
    const lessonWise = courses.filter((c) => Number(c.structure_type) === 2).map((c) => c.id);
    const subjectWise = courses.filter((c) => Number(c.structure_type) !== 2).map((c) => c.id);
    const links = subjectWise.length > 0
      ? await this.prisma.course_subject.findMany({
          where: { course_id: { in: subjectWise }, deleted_at: null },
          select: { subject_id: true },
        })
      : [];
    const subjectIds = [...new Set(links.map((l) => l.subject_id))];
    const lessonWhere: Prisma.lessonWhereInput[] = [];
    if (subjectIds.length > 0) lessonWhere.push({ subject_id: { in: subjectIds } });
    if (lessonWise.length > 0) lessonWhere.push({ course_id: { in: lessonWise }, subject_id: null });
    if (lessonWhere.length === 0) return [];
    const lessons = await this.prisma.lesson.findMany({
      where: { OR: lessonWhere, deleted_at: null },
      select: { id: true },
    });
    if (lessons.length === 0) return [];
    const files = await this.prisma.lesson_files.findMany({
      where: { lesson_id: { in: lessons.map((l) => l.id) }, attachment_type: 'quiz', deleted_at: null },
      select: { id: true },
    });
    return files.map((f) => f.id);
  }

  /** The course progress % the My Course cards show (0-100, whole number). */
  async getCourseProgressPercent(userId: string, courseId: string): Promise<number> {
    const { progress } = await this.calculateUserProgress(userId, courseId);
    return Math.max(0, Math.min(100, Math.round(progress)));
  }

  private async getUserById(userId: string) {
    return this.prisma.users.findFirst({
      where: {
        id: toIntId(userId),
        deleted_at: null,
      },
      select: {
        id: true,
        student_id: true,
        name: true,
        email: true,
        user_email: true,
        phone: true,
        role_id: true,
        course_id: true,
        status: true,
        device_id: true,
        image: true,
        premium: true,
      },
    });
  }

  private async getCourseById(courseId: string) {
    return this.prisma.course.findFirst({
      where: {
        id: toIntId(courseId),
        deleted_at: null,
      },
    });
  }

  /** Subject IDs linked to the given course via the course_subject pivot,
   * preserving pivot.position then subject.id for ordering. Returns [] for
   * an invalid courseId or a course with no linked subjects. */
  private async loadSubjectIdsForCourse(courseId: string): Promise<number[]> {
    const courseIdInt = toNullableIntId(courseId);
    if (courseIdInt === null) return [];

    const links = await this.prisma.course_subject.findMany({
      where: { course_id: courseIdInt, deleted_at: null },
      select: { subject_id: true, position: true },
      orderBy: [{ position: 'asc' }, { subject_id: 'asc' }],
    });

    return links.map((l) => l.subject_id);
  }

  /** Count of active subjects linked to a course via course_subject. */
  private async countSubjectsForCourse(courseId: string): Promise<number> {
    const courseIdInt = toNullableIntId(courseId);
    if (courseIdInt === null) return 0;

    const links = await this.prisma.course_subject.findMany({
      where: { course_id: courseIdInt, deleted_at: null },
      select: { subject_id: true },
    });

    if (links.length === 0) return 0;

    return this.prisma.subject.count({
      where: { id: { in: links.map((l) => l.subject_id) }, deleted_at: null },
    });
  }

  private async isUserEnrolled(userId: string, courseId: string): Promise<boolean> {
    const total = await this.prisma.enrol.count({
      where: {
        user_id: toIntId(userId),
        course_id: toIntId(courseId),
        deleted_at: null,
      },
    });

    return total > 0;
  }

  private async averageRatingByCourse(courseId: string): Promise<string> {
    const result = await this.prisma.review.aggregate({
      where: {
        course_id: toIntId(courseId),
        rating: { not: null },
        deleted_at: null,
      },
      _avg: {
        rating: true,
      },
    });

    const average = result._avg?.rating ?? 0;
    return average.toFixed(2);
  }

  private async totalReviewsByCourse(courseId: string): Promise<number> {
    return this.prisma.review.count({
      where: {
        course_id: toIntId(courseId),
        deleted_at: null,
      },
    });
  }

  private async ratingDistributionByCourse(courseId: string): Promise<Record<string, number>> {
    const groups = await this.prisma.review.groupBy({
      by: ['rating'],
      where: {
        course_id: toIntId(courseId),
        rating: { not: null },
        deleted_at: null,
      },
      _count: {
        rating: true,
      },
    });

    const rows: RatingRow[] = groups.map((g) => ({
      rating: g.rating ?? 0,
      rating_count: g._count?.rating ?? 0,
    }));

    return toRatingDistribution(rows);
  }

  private async getCourseLessonIds(courseId: string): Promise<number[]> {
    // course_subjects junction does not exist in MySQL; lesson.course_id
    // is populated directly by the PHP app (dual-write pattern).
    const courseIdInt = toNullableIntId(courseId);
    if (courseIdInt === null) return [];
    const rows = await this.prisma.lesson.findMany({
      where: {
        course_id: courseIdInt,
        deleted_at: null,
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });

    return rows.map((row) => row.id);
  }

  private async getSubjectLessonIds(subjectId: string): Promise<number[]> {
    const rows = await this.prisma.lesson.findMany({
      where: {
        subject_id: toNullableIntId(subjectId),
        deleted_at: null,
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });

    return rows.map((row) => row.id);
  }

  private async getLessonFilesForLesson(lessonId: string) {
    return this.prisma.lesson_files.findMany({
      where: {
        lesson_id: toIntId(lessonId),
        deleted_at: null,
      },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });
  }

  // Resolve a subject's display title (used to tag-match legacy content_asset
  // rows that were tagged by name but never FK-linked to a lesson).
  private async getSubjectTitleById(subjectId: unknown): Promise<string> {
    const sid = toNullableIntId(toStringValue(subjectId));
    if (sid === null) return '';
    const subject = await this.prisma.subject.findUnique({
      where: { id: sid },
      select: { title: true },
    });
    return subject?.title ?? '';
  }

  // Content Library assets (content_asset) that belong to a lesson — surfaced
  // to the student player so library content is no longer admin-only. Matched
  // by the FK lesson_id when set, OR by the legacy text lesson_tag + subject_tag
  // for older assets that were tagged by name but never FK-linked. Each row is
  // mapped to the EXACT lesson-file shape so both the web and Flutter players
  // render it as ordinary lesson content. Quizzes are excluded (content_asset
  // quizzes use a different question store than the lesson-file quiz flow).
  // Risha UAT 2026-08-14 — `lessonFileTitles` is what stops a lesson rendering
  // TWICE. Two one-shot backfills on 2026-04-30 copied every existing
  // lesson_files row into content_asset, tagged by lesson NAME (lesson_id was
  // NULL — that column only arrived on 2026-05-30). Those copies are inert: the
  // lesson_files row is what plays, scores and tracks progress, while the mirror
  // carries progress 0. Appending the library on top of lesson_files (added for
  // Majida 2026-07-31 so library-only content reaches students) therefore shows
  // every mirrored item a second time — lesson 307 rendered 24 rows for 12
  // pieces of content, and ASSESSMENT LESSON 1-4 each reached the student twice:
  // once as a real quiz and once as a dead "article" with no questions.
  //
  // Matching is on TITLE ALONE, deliberately. The backfill wrote the ASSESSMENT
  // copies as asset_type 'article' against a lesson_type 'quiz' original, so a
  // type-aware match would keep exactly the worst duplicates. Two rows in the
  // SAME lesson sharing a title are a mirror in every case seen on production;
  // genuinely library-only content (the case Majida reported) has no lesson_files
  // counterpart and is untouched.
  private async getContentAssetFilesForLesson(
    lessonId: string,
    lessonTitle: string,
    subjectTitle: string,
    lessonFileTitles: Iterable<unknown> = [],
  ): Promise<Record<string, unknown>[]> {
    const lid = toNullableIntId(lessonId);
    if (lid === null) return [];

    const mirroredTitles = new Set<string>();
    for (const title of lessonFileTitles) {
      const normalized = normalizeContentTitle(title);
      if (normalized !== '') mirroredTitles.add(normalized);
    }

    const or: Record<string, unknown>[] = [{ lesson_id: lid }];
    const lt = lessonTitle.trim();
    const st = subjectTitle.trim();
    if (lt !== '' && st !== '') {
      // Only tag-match UNLINKED assets so an asset FK-linked to another lesson
      // can never leak in here via a name collision.
      or.push({ lesson_id: null, lesson_tag: lt, subject_tag: st });
    }

    const assets = await this.prisma.content_asset.findMany({
      where: { deleted_at: null, asset_type: { not: 'quiz' }, OR: or },
      orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
    });

    return assets
      .filter((a) => !mirroredTitles.has(normalizeContentTitle(a.title)))
      .map((a) => this.mapContentAssetToLessonFile(a, lid));
  }

  // Map one content_asset row onto the lesson-file shape produced by
  // buildLessonFileData (every field present + correctly typed so the strict
  // Flutter model never crashes). Ids are offset by 1e9 so they never collide
  // with real lesson_files ids inside the same lesson.
  private mapContentAssetToLessonFile(
    a: Record<string, unknown>,
    lessonIdInt: number,
  ): Record<string, unknown> {
    const assetType = toStringValue(a.asset_type).trim().toLowerCase();
    const videoUrl = toStringValue(a.video_url);
    let lessonType = assetType;
    let attachmentType = '';
    let lessonProvider = toStringValue(a.provider).trim().toLowerCase();

    if (assetType === 'video') {
      lessonType = 'video';
      if (lessonProvider === '') {
        lessonProvider = /youtu/i.test(videoUrl) ? 'youtube' : /vimeo/i.test(videoUrl) ? 'vimeo' : '';
      }
    } else if (assetType === 'audio') {
      lessonType = 'audio';
      attachmentType = 'audio';
    } else if (assetType === 'article') {
      lessonType = 'article';
      attachmentType = 'article';
    } else if (assetType === 'document') {
      lessonType = 'document';
      attachmentType = /\.pdf($|\?)/i.test(toStringValue(a.attachment)) ? 'pdf' : 'document';
    }

    const resolvedType = this.resolveLessonType({
      lesson_type: lessonType,
      lesson_provider: lessonProvider,
      attachment_type: attachmentType,
    });
    const downloadUrl = toNullableString(a.download_url);

    return {
      id: 1_000_000_000 + toDbNumber(a.id),
      sub_title: '',
      title: toStringValue(a.title),
      lesson_id: lessonIdInt,
      parent_file_id: 0,
      description: toStringValue(a.summary),
      duration: toStringValue(a.duration),
      lesson_provider: lessonProvider,
      video_type: '',
      video_url: videoUrl,
      is_downloadable: downloadUrl ? 1 : 0,
      download_url: downloadUrl ?? '',
      lesson_type: lessonType,
      attachment_type: attachmentType,
      attachment_url: this.toFileUrl(a.attachment),
      audio_url: this.toFileUrl(a.audio_file),
      video_url_id: '',
      video_files: [] as unknown[],
      quiz_link: '',
      practice_link: '',
      progress: 0,
      vimeo_access_token: '',
      is_completed: 0,
      contact_number: '',
      type: resolvedType,
    };
  }

  private async getFileProgress(userId: string, lessonFileId: string, kind: CompletionKind): Promise<number> {
    if (isTimedKind(kind)) {
      const progressRow = await this.prisma.video_progress_status.findFirst({
        where: {
          user_id: toNullableIntId(userId),
          lesson_file_id: toNullableIntId(lessonFileId),
          deleted_at: null,
        },
        select: {
          total_duration: true,
          user_progress: true,
          status: true,
        },
        orderBy: { id: 'desc' },
      });

      if (!progressRow) {
        return 0;
      }

      if (progressRow.status === 1) {
        return 100;
      }

      const totalDuration = parseTimeToSeconds(timeColumnToString(progressRow.total_duration));
      const userProgress = parseTimeToSeconds(timeColumnToString(progressRow.user_progress));
      if (totalDuration <= 0) {
        return 0;
      }

      return Math.min(100, Math.round((userProgress / totalDuration) * 100));
    }

    if (isMaterialKind(kind)) {
      // A document / article counts as done once the student opened it
      // (saveMaterialProgress writes material_progress_status).
      const opened = await this.prisma.material_progress_status.count({
        where: {
          user_id: toNullableIntId(userId),
          lesson_file_id: toNullableIntId(lessonFileId),
          deleted_at: null,
        },
      });
      return opened > 0 ? 100 : 0;
    }

    if (kind === 'quiz') {
      const completed = await this.prisma.practice_attempt.count({
        where: {
          user_id: toNullableIntId(userId),
          lesson_file_id: lessonFileId,
          submit_status: true,
          deleted_at: null,
        },
      });

      return completed > 0 ? 100 : 0;
    }

    return 0;
  }

  private async getCompletedFilesForLesson(
    lessonId: string,
    userId: string,
    courseId?: string,
  ): Promise<number> {
    const lessonFiles = await this.getLessonFilesForLesson(lessonId);
    if (lessonFiles.length === 0) {
      return 0;
    }

    const videoIds: number[] = [];
    const materialIds: number[] = [];
    const quizIds: string[] = [];

    for (const file of lessonFiles) {
      const kind = completionKind(file);
      if (isTimedKind(kind)) videoIds.push(file.id);
      else if (isMaterialKind(kind)) materialIds.push(file.id);
      else if (kind === 'quiz') quizIds.push(String(file.id));
    }

    let videoCompleted = 0;
    if (videoIds.length > 0) {
      const videoProgressRows = await this.prisma.video_progress_status.findMany({
        where: {
          user_id: toNullableIntId(userId),
          status: 1,
          lesson_file_id: { in: videoIds },
          ...(courseId ? { course_id: toNullableIntId(courseId) } : {}),
          deleted_at: null,
        },
        select: { lesson_file_id: true },
        distinct: ['lesson_file_id'],
      });
      videoCompleted = videoProgressRows.length;
    }

    let materialCompleted = 0;
    if (materialIds.length > 0) {
      const materialRows = await this.prisma.material_progress_status.findMany({
        where: {
          user_id: toNullableIntId(userId),
          lesson_file_id: { in: materialIds },
          deleted_at: null,
        },
        select: { lesson_file_id: true },
        distinct: ['lesson_file_id'],
      });
      materialCompleted = materialRows.length;
    }

    let quizCompleted = 0;
    if (quizIds.length > 0) {
      const quizAttemptRows = await this.prisma.practice_attempt.findMany({
        where: {
          user_id: toNullableIntId(userId),
          submit_status: true,
          lesson_file_id: { in: quizIds },
          deleted_at: null,
        },
        select: { lesson_file_id: true },
        distinct: ['lesson_file_id'],
      });
      quizCompleted = quizAttemptRows.length;
    }

    return videoCompleted + materialCompleted + quizCompleted;
  }

  private async getUserPurchaseStatus(userId: string, courseId: string): Promise<'on' | 'off'> {
    const user = await this.getUserById(userId);
    if (!user) {
      return 'off';
    }

    if (user.role_id === 3) {
      return 'on';
    }

    if (user.premium === 1) {
      return 'on';
    }

    const course = await this.getCourseById(courseId);
    if (!course) {
      return 'off';
    }

    if (course.is_free_course === 1) {
      return 'on';
    }

    const now = new Date();
    const activePaymentCount = await this.prisma.payment_info.count({
      where: {
        user_id: toNullableIntId(userId),
        course_id: toNullableIntId(courseId),
        deleted_at: null,
        expiry_date: {
          not: null,
          gte: now,
        },
      },
    });

    return activePaymentCount > 0 ? 'on' : 'off';
  }

  private resolveLessonType(file: Record<string, unknown>): string {
    const lessonType = toStringValue(file.lesson_type).trim().toLowerCase();
    const lessonProvider = toStringValue(file.lesson_provider).trim().toLowerCase();
    const attachmentType = toStringValue(file.attachment_type).trim().toLowerCase();

    if (lessonType === 'video' && lessonProvider === 'youtube') {
      return 'youtube_video';
    }

    if (lessonType === 'video' && lessonProvider === 'vimeo') {
      return 'vimeo_video';
    }

    if (attachmentType === 'audio') {
      return 'audio';
    }

    if (attachmentType === 'article') {
      return 'article';
    }

    if (attachmentType === 'pdf') {
      return 'document';
    }

    if (attachmentType === 'quiz') {
      return 'quiz';
    }

    return capitalize(lessonType);
  }

  private async buildLessonFileData(
    file: Record<string, unknown>,
    lessonId: string,
    userId: string,
    _courseId: string,
  ): Promise<Record<string, unknown>> {
    const fileId = toStringValue(file.id);
    const resolvedType = this.resolveLessonType(file);
    const progress = await this.getFileProgress(userId, fileId, completionKind(file));

    const quizCount = await this.prisma.quiz.count({
      where: {
        lesson_file_id: toIntId(fileId),
        deleted_at: null,
      },
    });

    const videoFileRows = await this.prisma.vimeo_videolinks.findMany({
      where: {
        lesson_file_id: toNullableIntId(fileId),
        deleted_at: null,
      },
      select: {
        id: true,
        quality: true,
        rendition: true,
        height: true,
        width: true,
        type: true,
        link: true,
        fps: true,
        size: true,
        public_name: true,
        size_short: true,
        download_link: true,
      },
      orderBy: { id: 'asc' },
    });
    // Null-safe the numeric dims — Flutter types height/width as int, so a
    // null (videos without stored dimensions) crashes the player model.
    //
    // Mobile UAT 2026-07-27 — ExoPlayer crashed with
    //   UnrecognizedInputFormatException: None of the available extractors
    //   could read the stream
    // on 238 of the 242 video lesson files. Cause: Vimeo returns its HLS
    // entry FIRST in files[] and labels it `type: "video/mp4"` even though
    // the link is an .m3u8 *manifest*. The legacy sync cached that verbatim
    // into vimeo_videolinks, and we returned the rows id-ascending — so
    // video_files[0] was an HLS manifest advertising itself as MP4. Handed to
    // a progressive extractor, that is exactly the exception above.
    //
    // Fixed server-side (no Vimeo credentials required):
    //   1. report the honest MIME type for manifests + an explicit is_hls flag
    //      so a client can never again infer "mp4" from the type field, and
    //   2. sort real progressive MP4s ahead of manifests — the relative order
    //      of the progressive renditions is preserved, so the quality a client
    //      already picks does not change. Only the manifest moves to the end.
    const isHlsLink = (u: string): boolean => /\.m3u8(\?|$)/i.test(u);
    const videoFiles = videoFileRows
      .map((v) => {
        const link = toStringValue(v.link);
        const hls = isHlsLink(link);
        return {
          ...v,
          height: v.height ?? 0,
          width: v.width ?? 0,
          type: hls ? 'application/vnd.apple.mpegurl' : toStringValue(v.type) || 'video/mp4',
          is_hls: hls ? 1 : 0,
        };
      })
      // TTII 2026-12-25 — manifests FIRST now. Every cached progressive link
      // (player.vimeo.com/progressive_redirect/…) answers 404: the Vimeo
      // account hosting these videos no longer serves direct MP4 files, so the
      // app's player (which plays video_files[0]) failed on every legacy lesson.
      // The cached HLS manifests (player.vimeo.com/external/<id>.m3u8) still
      // play, and the app's player picks HLS up from the .m3u8 path (checked on
      // the 1.1.0 Android build against the test site). Progressive rows stay
      // in the list, after the manifest, in their original order.
      .sort((a, b) => b.is_hls - a.is_hls);

    // A single unambiguous URL the mobile player can use with no inspection —
    // the first entry above (the HLS manifest when there is one). Additive:
    // existing fields keep their current meaning.
    const playableUrl = toStringValue(videoFiles[0]?.link ?? '');

    const downloadUrl = toNullableString(file.download_url);
    const attachmentType = toStringValue(file.attachment_type);

    // Ansaba UAT 2026-05-22 — Flutter LessonFile model types id /
    // lesson_id / parent_file_id as int. Same reasoning as the sibling
    // Video/Material builders (commit ba2ecc9d).
    return {
      id: toNullableIntId(fileId) ?? 0,
      sub_title: toStringValue(file.sub_title),
      title: toStringValue(file.title),
      lesson_id: toNullableIntId(lessonId) ?? 0,
      parent_file_id: toNullableIntId(toStringValue(file.parent_file_id)) ?? 0,
      description: toStringValue(file.summary),
      duration: toStringValue(file.duration),
      lesson_provider: toStringValue(file.lesson_provider),
      video_type: toStringValue(file.video_type),
      video_url: toStringValue(file.video_url),
      is_downloadable: downloadUrl ? 1 : 0,
      download_url: downloadUrl ?? '',
      lesson_type: toStringValue(file.lesson_type),
      attachment_type: attachmentType,
      attachment_url: this.toFileUrl(file.attachment),
      audio_url: this.toFileUrl(file.audio_file),
      video_url_id: '',
      video_files: videoFiles,
      // Mobile UAT 2026-07-27 — hand the app one field it can pass straight to
      // video_player/ExoPlayer. NB `video_url` above is the legacy column and
      // is a vimeo.com *watch page* on 109 rows (empty on 243), so it is not
      // safe to play; use this instead.
      playable_url: playableUrl,
      // TTII 2026-12-25 — our own quiz page (signed, per student + file) instead
      // of the legacy PHP practice page; see content/app-quiz-link.ts.
      quiz_link: attachmentType === 'quiz' ? this.quizLinkFor(userId, fileId) : '',
      question_count: quizCount,
      practice_link:
        attachmentType === 'practice' ? `${this.appBaseUrl}/practice/index/${userId}/${fileId}` : '',
      progress,
      vimeo_access_token: '',
      is_completed: progress === 100 ? 1 : 0,
      contact_number: '',
      type: resolvedType,
    };
  }

  private async calculateUserProgress(
    userId: string,
    courseId = '',
    subjectId = '',
  ): Promise<{
    progress: number;
    totalVideos: number;
    completedVideos: number;
    totalMaterials: number;
    completedMaterials: number;
    totalPractice: number;
    attemptedPractices: number;
  }> {
    const lessonIds = subjectId !== '' ? await this.getSubjectLessonIds(subjectId) : await this.getCourseLessonIds(courseId);

    if (lessonIds.length === 0) {
      return {
        progress: 0,
        totalVideos: 0,
        completedVideos: 0,
        totalMaterials: 0,
        completedMaterials: 0,
        totalPractice: 0,
        attemptedPractices: 0,
      };
    }

    // These three reads depend only on lessonIds — run them in one round-trip
    // wave instead of serially (remote-DB latency dominates). Perf 2026-07-04.
    const lessonIdsStr = lessonIds.map((id) => String(id));
    const [lessonFiles, totalPractice, attemptedPracticeRows] = await Promise.all([
      this.prisma.lesson_files.findMany({
        where: {
          lesson_id: { in: lessonIds },
          deleted_at: null,
        },
        select: {
          id: true,
          lesson_type: true,
          attachment_type: true,
        },
      }),
      this.prisma.practice_attempt.count({
        where: {
          user_id: toNullableIntId(userId),
          lesson_id: { in: lessonIdsStr },
          deleted_at: null,
        },
      }),
      this.prisma.practice_attempt.findMany({
        where: {
          user_id: toNullableIntId(userId),
          lesson_id: { in: lessonIdsStr },
          submit_status: true,
          deleted_at: null,
        },
        select: { id: true },
        distinct: ['id'],
      }),
    ]);

    const videoIds: number[] = [];
    const materialIds: number[] = [];

    for (const lessonFile of lessonFiles) {
      const lessonType = (lessonFile.lesson_type ?? '').trim().toLowerCase();

      if (lessonType === 'video') {
        videoIds.push(lessonFile.id);
      }

      if (isMaterialKind(completionKind(lessonFile))) {
        materialIds.push(lessonFile.id);
      }
    }

    const totalVideos = videoIds.length;
    const totalMaterials = materialIds.length;

    let completedVideos = 0;
    if (videoIds.length > 0) {
      const completedVideoRows = await this.prisma.video_progress_status.findMany({
        where: {
          user_id: toNullableIntId(userId),
          status: 1,
          lesson_file_id: { in: videoIds },
          deleted_at: null,
        },
        select: { lesson_file_id: true },
        distinct: ['lesson_file_id'],
      });
      completedVideos = completedVideoRows.length;
    }

    let completedMaterials = 0;
    if (materialIds.length > 0) {
      const materialRows = await this.prisma.material_progress_status.findMany({
        where: {
          user_id: toNullableIntId(userId),
          lesson_file_id: { in: materialIds },
          deleted_at: null,
        },
        select: { lesson_file_id: true },
        distinct: ['lesson_file_id'],
      });
      completedMaterials = materialRows.length;
    }

    const attemptedPractices = attemptedPracticeRows.length;

    const totalActivities = totalVideos + totalMaterials + totalPractice;
    const completedActivities = completedVideos + completedMaterials + attemptedPractices;
    const progress = totalActivities > 0 ? (completedActivities / totalActivities) * 100 : 0;

    return {
      progress,
      totalVideos,
      completedVideos,
      totalMaterials,
      completedMaterials,
      totalPractice,
      attemptedPractices,
    };
  }

  private async buildCourseData(
    course: Record<string, unknown>,
    userId: string,
    priceRange?: { priceMin: string; priceMax: string },
    counts?: { activeOfferingCount: number; combinationCount: number; learningModes: string[] },
  ): Promise<Record<string, unknown>> {
    const courseId = toStringValue(course.id);
    const description = stripHtml(toStringValue(course.description));

    // Lesson-wise courses (structure_type=2) have no subjects (Naji 2026-06-23).
    const structureType = Number(course.structure_type) === 2 ? 2 : 1;

    // These per-course reads are independent — issue them together in one wave
    // instead of six serial round-trips each (the remote-DB hop dominates the
    // course-list latency; the outer loop stays sequential to bound pool use).
    // Perf 2026-07-04.
    // TTII 2026-12-25 — subjects/lessons come from getCourseCardCounts so the
    // cards count what the course page actually lists (lessons under shared
    // subjects included; lesson-wise courses count only their direct lessons).
    const [enrolments, cardCounts, totalReviews, totalRating, isEnrolled] =
      await Promise.all([
        this.prisma.enrol.count({
          where: { course_id: toNullableIntId(courseId), deleted_at: null },
        }),
        this.getCourseCardCounts([toNullableIntId(courseId) ?? 0]),
        this.totalReviewsByCourse(courseId),
        this.averageRatingByCourse(courseId),
        this.isUserEnrolled(userId, courseId),
      ]);
    const counted = cardCounts.get(toNullableIntId(courseId) ?? 0);
    const lessonsCount = counted?.lessons ?? 0;
    const subjectCount = structureType === 2 ? 0 : counted?.subjects ?? 0;

    const featuresRaw = toStringValue(course.features);

    // Ansaba UAT 2026-05-22 — Flutter Course model types `id` as int.
    // Sibling builders (buildLessonVideoData / buildLessonMaterialData)
    // were also converted in commit ba2ecc9d for the same reason. Web
    // consumers wrap reads with asString() so int/string is transparent.
    const courseIdInt = toNullableIntId(courseId) ?? 0;
    // Ansaba UAT 2026-05-27 — Flutter Course model also types
    // `subjects`, `lessons`, and `progress` as int. Previously we only
    // exposed `subject_count` / `lessons_count` (PHP-snake-case) and
    // never sent `progress` — Flutter's null-safety threw "type 'Null'
    // is not a subtype of type 'int'" the moment those fields were
    // read on the My Course / Home Ongoing Courses cards. Add the
    // mobile aliases as native ints. Web consumers reading the legacy
    // *_count names keep working unchanged.
    const progressPct = isEnrolled
      ? (await this.calculateUserProgress(userId, courseId)).progress
      : 0;

    // Course price RANGE across this course's offerings / certificate
    // packages. Same rupee units as `price` / `offer_price`. The list path
    // passes a pre-batched range (avoids an N+1); the single-course path
    // computes it here. Falls back to the course's own `price` when the course
    // has no offering rows so cards never render an empty range.
    let priceMin: string;
    let priceMax: string;
    if (priceRange) {
      ({ priceMin, priceMax } = priceRange);
    } else {
      // Single-course path (getCourseDetails). Defensive: price range is
      // non-critical, so never let it break the course payload.
      try {
        ({ priceMin, priceMax } = await this.computeCoursePriceRange(courseId, toStringValue(course.price)));
      } catch {
        priceMin = toStringValue(course.price);
        priceMax = toStringValue(course.price);
      }
    }

    // Course-card counts: active offerings + active certificate combinations,
    // plus the distinct delivery modes (learning mode). The list path passes
    // pre-batched counts (avoids an N+1); the single-course path computes them
    // here. Non-critical DISPLAY data — never let it break the course payload.
    let activeOfferingCount: number;
    let combinationCount: number;
    let learningModes: string[];
    if (counts) {
      ({ activeOfferingCount, combinationCount, learningModes } = counts);
    } else {
      try {
        ({ activeOfferingCount, combinationCount, learningModes } = await this.computeCourseCounts(courseId));
      } catch {
        activeOfferingCount = 0;
        combinationCount = 0;
        learningModes = [];
      }
    }

    return {
      id: courseIdInt,
      title: toStringValue(course.title),
      code: toStringValue(course.course_code) || toStringValue(course.code),
      short_name: toStringValue(course.short_name),
      tags: this.parseCourseTags(course.meta_keywords),
      label: toStringValue(course.label),
      level: toStringValue(course.level),
      status: toStringValue(course.status),
      // Eligibility / prerequisites text (counsellor + student course detail).
      // The course table has no dedicated "eligibility" column, so the existing
      // `requirements` field (admin course form → Requirements) is the real
      // backing data. Stripped of any rich-text markup for safe inline display.
      requirements: stripHtml(toStringValue(course.requirements)),
      // Delivery mode flag (1 = Online, 0 = Offline). Schema default is 1, so a
      // missing/null value defaults to Online to match the DB default.
      is_online: Number(course.is_online ?? 1) === 0 ? 0 : 1,
      price: toStringValue(course.price),
      price_min: priceMin,
      price_max: priceMax,
      offer_price: toStringValue(course.sale_price),
      description,
      short_description: toShortDescription(description),
      duration: toStringValue(course.duration),
      thumbnail: this.toFileUrl(course.thumbnail),
      cover_image: this.toFileUrl(course.course_icon),
      enrolments,
      features: parseFeatureList(featuresRaw),
      who_should_enrol: parseWhoShouldEnrol(featuresRaw),
      is_enrolled: isEnrolled ? 1 : 0,
      lessons_count: lessonsCount,
      subject_count: subjectCount,
      // 1 = Subject-wise, 2 = Lesson-wise (Course→Lesson→Content, no subjects).
      structure_type: structureType,
      // Mobile-app aliases (Flutter Dart types these as int).
      lessons: lessonsCount,
      subjects: subjectCount,
      progress: Math.round(progressPct),
      total_reviews: totalReviews,
      total_rating: totalRating,
      // Course-card counts (additive). active_offering_count = non-deleted
      // offerings with status 'active'; combination_count = non-deleted
      // certificate_combinations with status 'active'. learning_mode is the
      // distinct set of real offerings.delivery_mode values across the active
      // offerings (e.g. "cohort", "self_paced"); empty when no active offerings.
      active_offering_count: activeOfferingCount,
      combination_count: combinationCount,
      learning_mode: learningModes,
    };
  }

  // Lowest / highest price a course actually offers, derived from the spread
  // of `offerings` and their `offering_certificate_packages`. Values are in
  // the same rupee units as the legacy `course.price` field and returned as
  // strings to match `price` / `offer_price`. When the course has no offering
  // rows we fall back to the course's own price for both ends.
  private async computeCoursePriceRange(
    courseId: string,
    fallbackPrice: string,
  ): Promise<{ priceMin: string; priceMax: string }> {
    const courseIdInt = toNullableIntId(courseId);

    const prices: number[] = [];

    if (courseIdInt !== null) {
      const offerings = await this.prisma.offerings.findMany({
        where: { course_id: courseIdInt, deleted_at: null },
        select: {
          id: true,
          offered_fee: true,
          base_fee: true,
          pricing_amount: true,
        },
      });

      for (const offering of offerings) {
        // Prefer the offered (post-discount) fee; fall back to base/pricing.
        const fee = offering.offered_fee ?? offering.base_fee ?? offering.pricing_amount;
        if (fee !== null && fee !== undefined) {
          const n = Number(fee);
          if (Number.isFinite(n) && n > 0) prices.push(n);
        }
      }

      const offeringIds = offerings.map((o) => o.id);
      if (offeringIds.length > 0) {
        const packages = await this.prisma.offering_certificate_packages.findMany({
          where: { offering_id: { in: offeringIds }, deleted_at: null },
          select: { offered_fee: true, base_fee: true },
        });

        for (const pkg of packages) {
          const fee = pkg.offered_fee ?? pkg.base_fee;
          if (fee !== null && fee !== undefined) {
            const n = Number(fee);
            if (Number.isFinite(n) && n > 0) prices.push(n);
          }
        }
      }
    }

    if (prices.length === 0) {
      // No offering rows — both ends collapse to the course's own price.
      return { priceMin: fallbackPrice, priceMax: fallbackPrice };
    }

    const min = Math.min(...prices);
    const max = Math.max(...prices);
    return { priceMin: String(min), priceMax: String(max) };
  }

  /**
   * Batched price-range lookup for many courses at once — avoids the N+1 that a
   * per-course computeCoursePriceRange would cause in listCourses (an
   * unpaginated catalogue endpoint). Two queries total. Returns ranges ONLY for
   * courses that have real offering prices; callers fall back to the course's
   * own price for the rest.
   */
  private async computeCoursePriceRangeMap(
    courseIds: number[],
  ): Promise<Map<number, { priceMin: string; priceMax: string }>> {
    const map = new Map<number, { priceMin: string; priceMax: string }>();
    if (courseIds.length === 0) return map;

    const offerings = await this.prisma.offerings.findMany({
      where: { course_id: { in: courseIds }, deleted_at: null },
      select: { id: true, course_id: true, offered_fee: true, base_fee: true, pricing_amount: true },
    });

    const offeringToCourse = new Map<number, number>();
    const pricesByCourse = new Map<number, number[]>();
    const pushPrice = (courseId: number, fee: unknown): void => {
      if (fee === null || fee === undefined) return;
      const n = Number(fee);
      if (!Number.isFinite(n) || n <= 0) return;
      const arr = pricesByCourse.get(courseId) ?? [];
      arr.push(n);
      pricesByCourse.set(courseId, arr);
    };

    for (const o of offerings) {
      if (o.course_id === null || o.course_id === undefined) continue;
      offeringToCourse.set(o.id, o.course_id);
      pushPrice(o.course_id, o.offered_fee ?? o.base_fee ?? o.pricing_amount);
    }

    const offeringIds = offerings.map((o) => o.id);
    if (offeringIds.length > 0) {
      const packages = await this.prisma.offering_certificate_packages.findMany({
        where: { offering_id: { in: offeringIds }, deleted_at: null },
        select: { offering_id: true, offered_fee: true, base_fee: true },
      });
      for (const pkg of packages) {
        if (pkg.offering_id === null || pkg.offering_id === undefined) continue;
        const courseId = offeringToCourse.get(pkg.offering_id);
        if (courseId === undefined) continue;
        pushPrice(courseId, pkg.offered_fee ?? pkg.base_fee);
      }
    }

    for (const [courseId, prices] of pricesByCourse) {
      if (prices.length === 0) continue;
      map.set(courseId, { priceMin: String(Math.min(...prices)), priceMax: String(Math.max(...prices)) });
    }
    return map;
  }

  /**
   * Batched card-count lookup for many courses at once — mirrors
   * computeCoursePriceRangeMap so listCourses never issues a per-course count
   * query (N+1). Two grouped queries total. For each course returns:
   *   - activeOfferingCount: non-deleted `offerings` with status = 'active'
   *   - combinationCount:    non-deleted `certificate_combinations` with status = 'active'
   *   - learningModes:       distinct `offerings.delivery_mode` (real column) across
   *                          this course's active offerings, surfaced as learning mode
   * Courses absent from the maps simply have 0 / [] (the caller defaults them).
   */
  private async computeCourseCountsMap(
    courseIds: number[],
  ): Promise<Map<number, { activeOfferingCount: number; combinationCount: number; learningModes: string[] }>> {
    const map = new Map<number, { activeOfferingCount: number; combinationCount: number; learningModes: string[] }>();
    if (courseIds.length === 0) return map;

    const ensure = (
      courseId: number,
    ): { activeOfferingCount: number; combinationCount: number; learningModes: string[] } => {
      const existing = map.get(courseId);
      if (existing) return existing;
      const created = { activeOfferingCount: 0, combinationCount: 0, learningModes: [] as string[] };
      map.set(courseId, created);
      return created;
    };

    // Active offerings per course (+ their distinct delivery_mode for learning mode).
    // "Active" means status='active' AND enrollment window still open (enrollment_end
    // null = open, or >= start of today).
    const today = startOfTodayUtc();
    const activeOfferings = await this.prisma.offerings.findMany({
      where: {
        course_id: { in: courseIds },
        status: 'active',
        deleted_at: null,
        OR: [{ enrollment_end: null }, { enrollment_end: { gte: today } }],
      },
      select: { course_id: true, delivery_mode: true },
    });
    for (const offering of activeOfferings) {
      const entry = ensure(offering.course_id);
      entry.activeOfferingCount += 1;
      const mode = toStringValue(offering.delivery_mode);
      if (mode !== '' && !entry.learningModes.includes(mode)) entry.learningModes.push(mode);
    }

    // Active (non-deleted) certificate combinations per course. course_id is Int?.
    const combinations = await this.prisma.certificate_combinations.findMany({
      where: { course_id: { in: courseIds }, status: 'active', deleted_at: null },
      select: { course_id: true },
    });
    for (const combo of combinations) {
      if (combo.course_id === null || combo.course_id === undefined) continue;
      ensure(combo.course_id).combinationCount += 1;
    }

    return map;
  }

  // Per-course version of computeCourseCountsMap for the single-course path
  // (getCourseDetails). Card counts are non-critical DISPLAY data, so the caller
  // wraps this and falls back to zeros if it throws.
  private async computeCourseCounts(
    courseId: string,
  ): Promise<{ activeOfferingCount: number; combinationCount: number; learningModes: string[] }> {
    const courseIdInt = toNullableIntId(courseId);
    if (courseIdInt === null) {
      return { activeOfferingCount: 0, combinationCount: 0, learningModes: [] };
    }

    // "Active" means status='active' AND enrollment window still open (enrollment_end
    // null = open, or >= start of today).
    const today = startOfTodayUtc();
    const activeOfferings = await this.prisma.offerings.findMany({
      where: {
        course_id: courseIdInt,
        status: 'active',
        deleted_at: null,
        OR: [{ enrollment_end: null }, { enrollment_end: { gte: today } }],
      },
      select: { delivery_mode: true },
    });

    const learningModes: string[] = [];
    for (const offering of activeOfferings) {
      const mode = toStringValue(offering.delivery_mode);
      if (mode !== '' && !learningModes.includes(mode)) learningModes.push(mode);
    }

    const combinationCount = await this.prisma.certificate_combinations.count({
      where: { course_id: courseIdInt, status: 'active', deleted_at: null },
    });

    return { activeOfferingCount: activeOfferings.length, combinationCount, learningModes };
  }

  async listCategories(): Promise<Record<string, unknown>[]> {
    const rows = await this.prisma.category.findMany({
      where: {
        deleted_at: null,
      },
      select: {
        id: true,
        code: true,
        name: true,
        parent: true,
        slug: true,
        description: true,
        short_description: true,
        video_type: true,
        video_url: true,
        font_awesome_class: true,
        thumbnail: true,
        category_icon: true,
      },
      orderBy: { id: 'asc' },
    });

    return rows.map((row) => ({
      id: row.id,
      code: row.code ?? '',
      name: row.name ?? '',
      parent: row.parent ?? '',
      slug: row.slug ?? '',
      description: row.description ?? '',
      short_description: row.short_description ?? '',
      video_type: row.video_type ?? '',
      video_url: row.video_url ?? '',
      font_awesome_class: row.font_awesome_class ?? '',
      thumbnail: this.toFileUrl(row.thumbnail),
      icon: this.toFileUrl(row.category_icon),
    }));
  }

  async getCategoryDetails(categoryId: string): Promise<Record<string, unknown> | null> {
    const category = await this.prisma.category.findFirst({
      where: {
        id: toIntId(categoryId),
        deleted_at: null,
      },
      select: {
        id: true,
        name: true,
        description: true,
        thumbnail: true,
        video_url: true,
      },
    });

    if (!category) {
      return null;
    }

    const courses = await this.prisma.course.findMany({
      where: {
        category_id: toNullableIntId(categoryId),
        deleted_at: null,
      },
      orderBy: { id: 'asc' },
    });

    let enrolCount = 0;
    const courseData: Record<string, unknown>[] = [];

    for (const course of courses) {
      const courseEnrolCount = await this.prisma.enrol.count({
        where: {
          course_id: course.id,
          deleted_at: null,
        },
      });
      enrolCount += courseEnrolCount;

      courseData.push({
        ...course,
        thumbnail: this.toFileUrl(course.thumbnail),
        course_icon: this.toFileUrl(course.course_icon),
        total_reviews: await this.totalReviewsByCourse(String(course.id)),
        total_rating: await this.averageRatingByCourse(String(course.id)),
      });
    }

    return {
      category_name: category.name ?? '',
      category_description: category.description ?? '',
      thumbnail: this.toFileUrl(category.thumbnail),
      video_url: category.video_url ?? '',
      enroll_count: enrolCount,
      courses: courseData,
    };
  }

  async listCourses(
    userId: string,
    options?: { enrolledOnly?: boolean },
  ): Promise<Record<string, unknown>[]> {
    let courseIdFilter: number[] | undefined;

    if (options?.enrolledOnly) {
      const userIntId = toNullableIntId(userId);
      if (userIntId === null) {
        return [];
      }

      const enrolments = await this.prisma.enrol.findMany({
        where: {
          user_id: userIntId,
          deleted_at: null,
        },
        select: { course_id: true },
      });

      courseIdFilter = [
        ...new Set(
          enrolments
            .map((e) => e.course_id)
            .filter((id): id is number => id !== null && id !== undefined),
        ),
      ];

      if (courseIdFilter.length === 0) {
        return [];
      }
    }

    const rows = await this.prisma.course.findMany({
      where: {
        deleted_at: null,
        ...(courseIdFilter !== undefined ? { id: { in: courseIdFilter } } : {}),
      },
      orderBy: { id: 'asc' },
    });

    // Batch the price-range lookup for ALL courses up front (2 queries total)
    // instead of 2 per course inside buildCourseData — avoids an N+1 on this
    // unpaginated catalogue endpoint. Price range is non-critical DISPLAY data:
    // a failure here must NEVER break the course list (the course dropdown in
    // the lead/edit forms reads this endpoint), so swallow and fall back.
    const courseIdsForBatch = rows
      .map((r) => r.id)
      .filter((id): id is number => id !== null && id !== undefined);

    let priceRangeMap = new Map<number, { priceMin: string; priceMax: string }>();
    try {
      priceRangeMap = await this.computeCoursePriceRangeMap(courseIdsForBatch);
    } catch {
      /* keep empty map — buildCourseData falls back to each course's own price */
    }

    // Batch the card counts (active offerings + certificate combinations) for ALL
    // courses up front (2 grouped queries total) — same N+1 avoidance as the price
    // range. Counts are non-critical DISPLAY data: a failure must NEVER break the
    // course list, so swallow and fall back to zeros per course.
    let countsMap = new Map<
      number,
      { activeOfferingCount: number; combinationCount: number; learningModes: string[] }
    >();
    try {
      countsMap = await this.computeCourseCountsMap(courseIdsForBatch);
    } catch {
      /* keep empty map — buildCourseData falls back to zero counts per course */
    }

    const result: Record<string, unknown>[] = [];
    for (const row of rows) {
      const rec = row as unknown as Record<string, unknown>;
      const fallbackPrice = toStringValue(rec.price);
      const range = priceRangeMap.get(row.id) ?? { priceMin: fallbackPrice, priceMax: fallbackPrice };
      const counts = countsMap.get(row.id) ?? {
        activeOfferingCount: 0,
        combinationCount: 0,
        learningModes: [],
      };
      result.push(await this.buildCourseData(rec, userId, range, counts));
    }

    return result;
  }

  async getCourseDetails(userId: string, courseId: string): Promise<Record<string, unknown> | null> {
    const course = await this.getCourseById(courseId);
    if (!course) {
      return null;
    }

    const user = await this.getUserById(userId);
    const courseData = await this.buildCourseData(course as unknown as Record<string, unknown>, userId);

    const subjectIdsForCourse = await this.loadSubjectIdsForCourse(courseId);
    const subjects = subjectIdsForCourse.length === 0
      ? []
      : await this.prisma.subject.findMany({
          where: {
            id: { in: subjectIdsForCourse },
            deleted_at: null,
          },
          select: {
            id: true,
            title: true,
            thumbnail: true,
          },
        });
    // Preserve pivot ordering (loadSubjectIdsForCourse orders by position).
    const subjectByIdForDetails = new Map(subjects.map((s) => [s.id, s]));
    const orderedSubjectsForDetails = subjectIdsForCourse
      .map((id) => subjectByIdForDetails.get(id))
      .filter((s): s is NonNullable<typeof s> => s !== undefined);

    const subjectData = orderedSubjectsForDetails.map((subject) => ({
      id: subject.id,
      title: subject.title,
      thumbnail: this.toFileUrl(subject.thumbnail),
    }));

    const demoVideos = await this.prisma.demo_video.findMany({
      where: {
        course_id: toNullableIntId(courseId),
        deleted_at: null,
      },
      select: {
        id: true,
        title: true,
        video_type: true,
        video_url: true,
        thumbnail: true,
      },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });

    const demoVideoData = demoVideos.map((video) => ({
      id: video.id,
      title: video.title ?? '',
      video_type: video.video_type ?? '',
      video_url: video.video_url ?? '',
      thumbnail: this.toFileUrl(video.thumbnail),
    }));

    // Reviews: separate queries instead of JOIN
    const reviewRows = await this.prisma.review.findMany({
      where: {
        course_id: toNullableIntId(courseId),
        deleted_at: null,
      },
      orderBy: { id: 'asc' },
    });

    // Batch fetch related courses and users for reviews
    const reviewCourseIds = [...new Set(reviewRows.map((r) => r.course_id).filter((v): v is number => v !== null))];
    const reviewUserIds = [...new Set(reviewRows.map((r) => r.user_id).filter((v): v is number => v !== null))];

    const [reviewCourses, reviewUsers] = await Promise.all([
      reviewCourseIds.length > 0
        ? this.prisma.course.findMany({
            where: { id: { in: reviewCourseIds } },
            select: { id: true, title: true },
          })
        : [],
      reviewUserIds.length > 0
        ? this.prisma.users.findMany({
            where: { id: { in: reviewUserIds } },
            select: { id: true, name: true, image: true },
          })
        : [],
    ]);

    const courseMap = new Map(reviewCourses.map((c) => [c.id, c]));
    const userMap = new Map(reviewUsers.map((u) => [u.id, u]));

    const reviewData: Record<string, unknown>[] = [];
    for (const review of reviewRows) {
      const reviewLikeCount = await this.prisma.review_like.count({
        where: {
          review_id: review.id,
          deleted_at: null,
        },
      });

      const isLikedByUser = await this.prisma.review_like.count({
        where: {
          review_id: review.id,
          user_id: toIntId(userId),
          deleted_at: null,
        },
      });

      const reviewCourse = review.course_id !== null ? courseMap.get(review.course_id) : null;
      const reviewUser = review.user_id !== null ? userMap.get(review.user_id) : null;

      reviewData.push({
        id: review.id,
        rating: review.rating ?? 0,
        user_id: review.user_id ?? '',
        course_id: review.course_id ?? '',
        review: review.review ?? '',
        date: formatLegacyDate(review.created_at),
        course: reviewCourse?.title ?? '',
        user: reviewUser?.name ?? '',
        like_count: reviewLikeCount,
        is_liked: isLikedByUser > 0 ? 1 : 0,
        image: this.toFileUrl(reviewUser?.image) || `${this.appBaseUrl}/uploads/dummy_user.jpg`,
      });
    }

    // Instructor: separate queries instead of JOIN
    const instructorEnrol = await this.prisma.instructor_enrol.findFirst({
      where: {
        course_id: toNullableIntId(courseId),
        deleted_at: null,
      },
      select: {
        instructor_id: true,
      },
    });

    let instructorData: Record<string, unknown> = {};
    if (instructorEnrol && instructorEnrol.instructor_id !== null) {
      const instructorUser = await this.prisma.users.findFirst({
        where: { id: instructorEnrol.instructor_id },
        select: { id: true, name: true, image: true },
      });

      if (instructorUser) {
        instructorData = {
          id: instructorUser.id,
          name: instructorUser.name ?? '',
          image: this.toFileUrl(instructorUser.image) || `${this.appBaseUrl}/uploads/dummy_user.jpg`,
        };
      }
    }

    const isEnrolled = await this.isUserEnrolled(userId, courseId);
    const purchaseStatus = await this.getUserPurchaseStatus(userId, courseId);

    return {
      user_data: {
        user_id: userId,
        student_id: user?.student_id ?? '',
        user_name: user?.name ?? '',
        role_id: user?.role_id ?? 0,
        course_id: user?.course_id ?? '',
        user_email: user?.user_email || user?.email || '',
        user_phone: user?.phone ?? '',
        device_id: user?.device_id ?? '',
        status: user?.status ?? 0,
        user_image: this.toFileUrl(user?.image),
      },
      course: courseData,
      subjects: subjectData,
      average_rating: await this.averageRatingByCourse(courseId),
      total_reviews: await this.totalReviewsByCourse(courseId),
      rating_data: await this.ratingDistributionByCourse(courseId),
      review: reviewData,
      instructor: instructorData,
      demo_videos: demoVideoData,
      call_us: '+91',
      whatsapp: '+91',
      is_enrolled: isEnrolled ? 1 : 0,
      is_purchased: purchaseStatus === 'on' ? 1 : 0,
      razorpay_api_key: env.PAYMENT_RAZORPAY_KEY_ID ?? '',
    };
  }

  /**
   * How this student's offering says content should be released.
   *
   * Naji/Risha 2026-08-29 — "students are unable to open the videos, as they are
   * showing as locked... we tried to see if it is subject based or lesson based,
   * such an option is not been shown anywhere." The option IS there: every
   * offering has a Content Release Strategy dropdown (Full / Cohort Based /
   * Subject Based, AddOfferingPage.tsx). It was written to `offerings` and then
   * read by NOTHING — the lock logic here never looked at it. Production has 6
   * offerings set to "Full (all at once)", including the live July and September
   * 2026 Montessori intakes, whose students were still being gated.
   *
   * Falls back to 'cohort' — today's behaviour — whenever the offering cannot be
   * resolved, so an unmapped student is never accidentally granted more than
   * they have now.
   */
  private async resolveContentReleaseStrategy(userId: string, courseId: string): Promise<string> {
    const DEFAULT_STRATEGY = 'cohort';
    const userIdInt = toNullableIntId(userId);
    const courseIdInt = toNullableIntId(courseId);
    if (userIdInt === null) return DEFAULT_STRATEGY;

    // Enrolled students keep their applications row via users.application_id;
    // `enrol` carries no offering_id and offerings.legacy_batch_id is unused, so
    // this is the only link from a learner to their intake.
    const user = await this.prisma.users.findFirst({
      where: { id: userIdInt },
      select: { application_id: true, student_id: true },
    });
    // TTII 2026-10-14 (Risha): a demo student shown to B2B clients is enrolled
    // in its courses but kept outside every batch, so it has no cohort and no
    // admission to resolve an intake from. A DEMO- code (never minted for a real
    // learner; real codes are TTS####) opens its enrolled courses like an
    // intake set to "Full (all at once)".
    if (isDemoStudentCode(user?.student_id)) return 'full';
    if (!user?.application_id) return DEFAULT_STRATEGY;

    const application = await this.prisma.applications.findFirst({
      where: { id: user.application_id, deleted_at: null },
      select: { offering_id: true, course_id: true },
    });
    if (!application?.offering_id) return DEFAULT_STRATEGY;
    // One learner has ONE application row, so if they are studying a different
    // course than the application covers, that offering says nothing about this
    // course — stay on the default rather than guess.
    if (courseIdInt !== null && application.course_id !== null && application.course_id !== courseIdInt) {
      return DEFAULT_STRATEGY;
    }

    const offering = await this.prisma.offerings.findFirst({
      where: { id: application.offering_id },
      select: { content_release_strategy: true },
    });
    const strategy = (offering?.content_release_strategy ?? '').trim().toLowerCase();
    return strategy === 'full' || strategy === 'subject' || strategy === 'cohort'
      ? strategy
      : DEFAULT_STRATEGY;
  }

  /** Every live cohort the learner is in (cohort_students holds row ids AND legacy text codes). */
  private async learnerCohorts(
    userId: string,
  ): Promise<Array<{ id: number; cohort_id: string | null; subject_id: number | null; course_id: number | null }>> {
    // cohort_students.cohort_id stores the stringified `cohorts.id`
    // (auto-increment int) — NOT the `cohorts.cohort_id` text code.
    // Verified by the centre add-students flow at
    // operations-service.ts:1657 which writes `String(input.cohortId)`
    // (the row id), and by the cohort listing at line 1534 which groups
    // student counts by `String(c.id)`.
    const cohortStudents = await this.prisma.cohort_students.findMany({
      where: {
        user_id: toNullableIntId(userId),
        deleted_at: null,
      },
      select: { cohort_id: true },
    });

    if (cohortStudents.length === 0) {
      return [];
    }

    // Production has TWO populations of cohort_students.cohort_id values:
    // (a) the stringified cohorts.id (e.g. "5", "1014") written by the
    //     new add-students flows at operations-service.ts:1657, and
    // (b) the legacy text code (e.g. "MMJAN26", "COH-1734...") inherited
    //     from the PHP LMS pre-migration.
    // Naji 2026-05-04 was still seeing locked subjects because the
    // initial fix only handled (a). We now query both shapes in one
    // round-trip and union the results.
    const rawCohortRefs = cohortStudents
      .map((cs) => (cs.cohort_id == null ? '' : String(cs.cohort_id).trim()))
      .filter((s) => s.length > 0);

    const cohortRowIds: number[] = [];
    const cohortTextCodes: string[] = [];
    for (const ref of rawCohortRefs) {
      const n = Number(ref);
      if (Number.isFinite(n) && n > 0 && /^\d+$/.test(ref)) {
        cohortRowIds.push(n);
      } else {
        cohortTextCodes.push(ref);
      }
    }

    if (cohortRowIds.length === 0 && cohortTextCodes.length === 0) return [];

    const cohortWhereOr: Prisma.cohortsWhereInput[] = [];
    if (cohortRowIds.length > 0) cohortWhereOr.push({ id: { in: cohortRowIds } });
    if (cohortTextCodes.length > 0) cohortWhereOr.push({ cohort_id: { in: cohortTextCodes } });

    const cohorts = await this.prisma.cohorts.findMany({
      where: {
        OR: cohortWhereOr,
        deleted_at: null,
      },
      select: { id: true, cohort_id: true, subject_id: true, course_id: true },
    });
    return cohorts;
  }

  /**
   * A course-wide cohort (subject_id NULL) the learner is in that serves this
   * course — via the cohort_courses pivot, or the cohort's own course_id — or
   * null. The lesson-wise counterpart of getCohortIdForSubject's course branch.
   */
  private async getCourseWideCohortId(userId: string, courseIdInt: number): Promise<string | null> {
    const courseWide = (await this.learnerCohorts(userId)).filter((c) => c.subject_id === null);
    if (courseWide.length === 0) return null;
    const served = await cohortCourseIdMap(this.prisma, courseWide.map((c) => ({ id: c.id, course_id: c.course_id })));
    const match = courseWide.find((c) => (served.get(c.id) ?? []).includes(courseIdInt));
    return match ? idString(match.cohort_id ?? match.id) : null;
  }

  private async getCohortIdForSubject(userId: string, subject: Record<string, unknown>): Promise<string | null> {
    const subjectIdInt = toNullableIntId(toStringValue(subject.id));
    if (subjectIdInt === null) return null;

    const cohorts = await this.learnerCohorts(userId);
    if (cohorts.length === 0) {
      return null;
    }

    // Match a cohort the student is enrolled in for this subject. We
    // accept either a direct subject_id match or a course-level cohort
    // whose course covers this subject (course_id match with subject_id
    // null) — both forms count as "cohort assigned for that subject"
    // per the release rule.
    const subjectRow = await this.prisma.subject.findFirst({
      where: { id: subjectIdInt, deleted_at: null },
      select: { id: true, course_id: true, master_subject_id: true, unlock_with_subject_id: true },
    });

    const own = await this.findCohortCoveringSubject(cohorts, subjectIdInt, subjectRow);
    if (own !== null) return own;

    // Risha/Majida 2026-09-23 — "5 Areas of Practical Work – Montessori Records"
    // is the practical component of "Montessori Methodology in Modern
    // Education" and must open with it, without restructuring the course. A
    // subject may name ONE partner (subject.unlock_with_subject_id); a cohort
    // covering the partner, by any of the rules above, covers this subject too.
    // Deliberately one hop: the partner's own partner is not followed, so two
    // subjects naming each other cannot loop.
    const partnerId = subjectRow?.unlock_with_subject_id ?? null;
    if (partnerId === null || partnerId === subjectIdInt) return null;
    const partnerRow = await this.prisma.subject.findFirst({
      where: { id: partnerId, deleted_at: null },
      select: { id: true, course_id: true, master_subject_id: true },
    });
    if (!partnerRow) return null;
    return this.findCohortCoveringSubject(cohorts, partnerRow.id, partnerRow);
  }

  /**
   * The matching half of getCohortIdForSubject: given the cohorts a learner is
   * in, return the one that covers `subjectIdInt`, or null.
   */
  private async findCohortCoveringSubject(
    cohorts: Array<{ id: number; cohort_id: string | null; subject_id: number | null; course_id: number | null }>,
    subjectIdInt: number,
    subjectRow: { course_id: number | null; master_subject_id: number | null } | null,
  ): Promise<string | null> {
    const subjectCourseId = subjectRow?.course_id ?? null;

    // Direct subject match
    for (const cohort of cohorts) {
      if (cohort.subject_id === subjectIdInt) {
        return idString(cohort.cohort_id ?? cohort.id);
      }
    }

    // Course-level cohort with no specific subject_id.
    // Naji 2026-08-19 — matched on the scalar course_id alone, so a "For Course"
    // cohort shared by PG and Diploma left the second program's lessons
    // padlocked with no error. The subject-wise branch above needs no change:
    // it is course-agnostic, and course_subject is a true many-to-many, so a
    // shared subject already unlocks for both.
    if (subjectCourseId !== null) {
      const courseIdsByCohort = await cohortCourseIdMap(
        this.prisma,
        cohorts.map((c) => ({ id: c.id, course_id: c.course_id })),
      );
      for (const cohort of cohorts) {
        if (cohort.subject_id !== null) continue;
        const served = courseIdsByCohort.get(cohort.id) ?? [];
        if (served.includes(subjectCourseId)) {
          return idString(cohort.cohort_id ?? cohort.id);
        }
      }
    }

    // Reverse master fallback: the cohort points to a master subject and
    // we're viewing one of its children. Check if any cohort.subject_id
    // matches our subject's master_subject_id.
    const ownMasterId = subjectRow?.master_subject_id ?? null;
    if (ownMasterId !== null) {
      for (const cohort of cohorts) {
        if (cohort.subject_id === ownMasterId) {
          return idString(cohort.cohort_id ?? cohort.id);
        }
      }
    }

    // Legacy fallback: check master_subject_id for cohort subjects that point to this subject
    const cohortSubjectIds = cohorts
      .map((c) => c.subject_id)
      .filter((v): v is number => v !== null);

    if (cohortSubjectIds.length === 0) return null;

    const subjects = await this.prisma.subject.findMany({
      where: {
        id: { in: cohortSubjectIds },
        deleted_at: null,
      },
      select: { id: true, master_subject_id: true },
    });

    for (const cohort of cohorts) {
      if (cohort.subject_id === null) continue;
      const subjectRow = subjects.find((s) => s.id === cohort.subject_id);
      if (!subjectRow) continue;
      const effectiveId = subjectRow.master_subject_id ?? subjectRow.id;
      if (effectiveId === subjectIdInt) {
        return idString(cohort.cohort_id ?? cohort.id);
      }
    }

    return null;
  }

  async getSubjects(userId: string, courseId: string): Promise<Record<string, unknown>[]> {
    const subjectIds = await this.loadSubjectIdsForCourse(courseId);
    if (subjectIds.length === 0) return [];

    const rows = await this.prisma.subject.findMany({
      where: {
        id: { in: subjectIds },
        deleted_at: null,
      },
      select: {
        id: true,
        title: true,
        description: true,
        thumbnail: true,
      },
    });
    // Preserve pivot ordering (subjectIds is already ordered by position, then id).
    const subjectMap = new Map(rows.map((s) => [s.id, s]));
    const subjects = subjectIds
      .map((id) => subjectMap.get(id))
      .filter((s): s is NonNullable<typeof s> => s !== undefined);

    const subjectData: Record<string, unknown>[] = [];

    // Naji/Risha 2026-08-29 — the offering's Content Release Strategy finally
    // decides this. "Full" and "Subject Based" both mean the learner may reach
    // every subject; only "Cohort Based" gates a subject behind cohort
    // membership. Resolved once for the whole list, not per subject.
    const releaseStrategy = await this.resolveContentReleaseStrategy(userId, courseId);
    const cohortGatesSubjects = releaseStrategy === 'cohort';

    for (const subject of subjects) {
      const cohortId = await this.getCohortIdForSubject(userId, subject as unknown as Record<string, unknown>);
      const totalLessons = await this.prisma.lesson.count({
        where: {
          subject_id: subject.id,
          deleted_at: null,
        },
      });
      const progress = await this.calculateUserProgress(userId, courseId, String(subject.id));

      subjectData.push({
        id: subject.id,
        title: subject.title,
        description: subject.description ?? '',
        thumbnail: this.toFileUrl(subject.thumbnail),
        total_lessons: totalLessons,
        progress: Math.round(progress.progress),
        cohort_id: cohortId ?? 0,
        is_locked: cohortGatesSubjects ? cohortId === null : false,
      });
    }

    return subjectData;
  }

  private async buildLessonData(
    lesson: Record<string, unknown>,
    userId: string,
    purchaseStatus: 'on' | 'off',
    lessonIndex: number,
    courseId: string,
  ): Promise<Record<string, unknown>> {
    const lessonId = toStringValue(lesson.id);
    const lessonFiles = await this.getLessonFilesForLesson(lessonId);

    const lessonFileData: Record<string, unknown>[] = [];
    for (const lessonFile of lessonFiles) {
      lessonFileData.push(await this.buildLessonFileData(lessonFile as unknown as Record<string, unknown>, lessonId, userId, courseId));
    }

    // Also surface Content Library assets attached to this lesson (FK or legacy
    // tag) so library content reaches students. Supplementary: completion and
    // locking below stay driven by the real lesson_files count.
    const subjectTitle = await this.getSubjectTitleById(lesson.subject_id);
    const assetFiles = await this.getContentAssetFilesForLesson(
      lessonId,
      toStringValue(lesson.title),
      subjectTitle,
      lessonFiles.map((f) => (f as unknown as Record<string, unknown>).title),
    );
    lessonFileData.push(...assetFiles);

    const totalLessonFiles = lessonFiles.length;
    const completedLessonFiles = await this.getCompletedFilesForLesson(lessonId, userId, courseId);
    const completedPercentage = totalLessonFiles > 0
      ? Math.round((completedLessonFiles / totalLessonFiles) * 100)
      : 0;

    const isCompleted = totalLessonFiles > 0
      ? completedLessonFiles >= totalLessonFiles
      : lessonIndex === 0;

    const videoCount = await this.prisma.lesson_files.count({
      where: {
        lesson_id: toIntId(lessonId),
        lesson_type: 'video',
        deleted_at: null,
      },
    });

    const lessonCourseId = toStringValue(lesson.course_id);

    // Ansaba UAT 2026-05-22 — Flutter Lesson model types id /
    // course_id / subject_id as int. Same reasoning as buildCourseData
    // and the sibling Video/Material builders.
    return {
      id: toNullableIntId(lessonId) ?? 0,
      title: toStringValue(lesson.title),
      course_id: toNullableIntId(lessonCourseId) ?? 0,
      subject_id: toNullableIntId(toStringValue(lesson.subject_id)) ?? 0,
      summary: toStringValue(lesson.summary),
      free: toStringValue(lesson.free) === 'on' ? 'on' : purchaseStatus,
      thumbnail: this.toFileUrl(lesson.thumbnail),
      video_count: videoCount,
      practice_link: `${this.appBaseUrl}/exam/practice_web_view/${userId}/${lessonCourseId}`,
      lesson_files_count: totalLessonFiles,
      completed_lesson_files: completedLessonFiles,
      completed_percentage: completedPercentage,
      lock: lessonIndex === 0 ? 0 : 1,
      lock_message: lessonIndex === 0 ? '' : 'Please complete the previous lesson',
      is_completed: isCompleted ? 1 : 0,
      lesson_files: lessonFileData,
    };
  }

  async getLessons(userId: string, subjectId: string): Promise<Record<string, unknown>[]> {
    const subject = await this.prisma.subject.findFirst({
      where: {
        id: toIntId(subjectId),
        deleted_at: null,
      },
      select: {
        id: true,
        course_id: true,
      },
    });

    if (!subject) {
      return [];
    }

    const courseId = idString(subject.course_id ?? '');

    const lessons = await this.prisma.lesson.findMany({
      where: {
        subject_id: toNullableIntId(subjectId),
        deleted_at: null,
      },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });

    const lessonsData: Record<string, unknown>[] = [];

    for (let index = 0; index < lessons.length; index += 1) {
      const lesson = lessons[index];
      if (!lesson) {
        continue;
      }

      const lessonCourseId = lesson.course_id !== null ? String(lesson.course_id) : courseId;
      const purchaseStatus = await this.getUserPurchaseStatus(userId, lessonCourseId);
      lessonsData.push(await this.buildLessonData(lesson as unknown as Record<string, unknown>, userId, purchaseStatus, index, courseId));
    }

    // Release rule, in the order the offering's Content Release Strategy says.
    //
    // Naji/Risha 2026-08-29 — "students are unable to open the videos, as they
    // are showing as locked". Only the FIRST lesson of a subject was open and
    // the rest padlocked, because with no cohort covering that subject the code
    // silently fell through to sequential gating (finish lesson 1 to open
    // lesson 2). The offering said "Full (all at once)"; nothing read it.
    const releaseStrategy = await this.resolveContentReleaseStrategy(userId, courseId);

    // Full: everything open, no cohort needed, no sequencing.
    // Subject Based: the SUBJECT is the unit of release, so once a learner can
    // see it, its lessons are not drip-fed one at a time.
    if (releaseStrategy === 'full' || releaseStrategy === 'subject') {
      this.unlockAllLessons(lessonsData);
      return lessonsData;
    }

    // Cohort Based (the default): a cohort covering this subject opens all of
    // it; otherwise fall back to the legacy sequential gating.
    const cohortIdForSubject = await this.getCohortIdForSubject(userId, subject as unknown as Record<string, unknown>);
    if (cohortIdForSubject !== null) {
      this.unlockAllLessons(lessonsData);
      return lessonsData;
    }

    this.applyLessonSequentialGating(lessonsData);
    return lessonsData;
  }

  // Bulk-unlock every lesson + file (Naji's cohort release rule).
  private unlockAllLessons(lessonsData: Record<string, unknown>[]): void {
    for (const lessonData of lessonsData) {
      lessonData.lock = 0;
      lessonData.lock_message = '';
      const files = Array.isArray(lessonData.lesson_files)
        ? (lessonData.lesson_files as Record<string, unknown>[])
        : [];
      for (const file of files) file.lock = 0;
    }
  }

  // Legacy sequential gating fallback: a lesson unlocks only once the previous
  // one is complete; within a lesson, files unlock in order. Shared by
  // getLessons (subject-wise) and getLessonsForCourse (lesson-wise).
  private applyLessonSequentialGating(lessonsData: Record<string, unknown>[]): void {
    let previousLessonCompleted = true;
    for (const lessonData of lessonsData) {
      if (toDbNumber(lessonData.is_completed) === 1) {
        previousLessonCompleted = true;
        continue;
      }

      lessonData.lock = previousLessonCompleted ? 0 : 1;
      lessonData.lock_message = previousLessonCompleted ? '' : 'Please complete the previous lesson';

      const files = Array.isArray(lessonData.lesson_files)
        ? (lessonData.lesson_files as Record<string, unknown>[])
        : [];

      if (toDbNumber(lessonData.lock) === 1) {
        for (const file of files) {
          file.lock = 1;
        }
        previousLessonCompleted = false;
        continue;
      }

      let previousFileCompleted = true;
      for (const file of files) {
        file.lock = previousFileCompleted ? 0 : 1;
        previousFileCompleted = toDbNumber(file.progress) === 100;
      }

      previousLessonCompleted = toDbNumber(lessonData.completed_percentage) === 100;
    }
  }

  // Lesson-wise courses (structure_type=2): lessons attach directly to the
  // course (subject_id NULL), so there is no subject layer. Mirrors getLessons
  // but keyed by course_id (Naji 2026-06-23).
  async getLessonsForCourse(userId: string, courseId: string): Promise<Record<string, unknown>[]> {
    const course = await this.prisma.course.findFirst({
      where: { id: toIntId(courseId), deleted_at: null },
      select: { id: true },
    });
    if (!course) {
      return [];
    }

    const lessons = await this.prisma.lesson.findMany({
      where: { course_id: toNullableIntId(courseId), subject_id: null, deleted_at: null },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });

    const lessonsData: Record<string, unknown>[] = [];
    for (let index = 0; index < lessons.length; index += 1) {
      const lesson = lessons[index];
      if (!lesson) {
        continue;
      }
      const purchaseStatus = await this.getUserPurchaseStatus(userId, courseId);
      lessonsData.push(
        await this.buildLessonData(lesson as unknown as Record<string, unknown>, userId, purchaseStatus, index, courseId),
      );
    }

    // "Full (all at once)" means the same here as on a subject-wise course.
    // "Cohort Based" now does too (TTII 2026-11-02, "Certification in AI
    // course students are unable to access lessons"): on a subject-wise course
    // a learner in a cohort covering the subject gets its lessons open, but a
    // lesson-wise course has no subject, so this branch never looked at
    // cohorts and every learner — even one in the intake's own course-wide
    // cohort — was gated one lesson at a time. A course-wide cohort
    // (subject_id NULL) serving this course now opens it the same way.
    // "Subject Based" is meaningless without subjects and stays sequential.
    const releaseStrategy = await this.resolveContentReleaseStrategy(userId, courseId);
    if (releaseStrategy === 'full') {
      this.unlockAllLessons(lessonsData);
      return lessonsData;
    }
    if (releaseStrategy === 'cohort' && (await this.getCourseWideCohortId(userId, course.id)) !== null) {
      this.unlockAllLessons(lessonsData);
      return lessonsData;
    }

    this.applyLessonSequentialGating(lessonsData);
    return lessonsData;
  }

  async getLessonIndex(userId: string, subjectId: string): Promise<Record<string, unknown>[]> {
    const lessons = await this.prisma.lesson.findMany({
      where: {
        subject_id: toNullableIntId(subjectId),
        deleted_at: null,
      },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });

    const lessonData: Record<string, unknown>[] = [];

    for (let index = 0; index < lessons.length; index += 1) {
      const lesson = lessons[index];
      if (!lesson) {
        continue;
      }

      const lessonCourseId = idString(lesson.course_id);
      const purchaseStatus = await this.getUserPurchaseStatus(userId, lessonCourseId);
      lessonData.push(
        await this.buildLessonData(
          lesson as unknown as Record<string, unknown>,
          userId,
          purchaseStatus,
          index,
          lessonCourseId,
        ),
      );
    }

    return lessonData;
  }

  async getLessonFileGroupedIndex(userId: string, lessonId: string): Promise<Record<string, unknown>[]> {
    const lesson = await this.prisma.lesson.findFirst({
      where: {
        id: toIntId(lessonId),
        deleted_at: null,
      },
      select: {
        id: true,
        course_id: true,
        title: true,
        subject_id: true,
      },
    });

    if (!lesson) {
      return [];
    }

    const courseId = idString(lesson.course_id);
    const lessonFiles = await this.getLessonFilesForLesson(lessonId);
    // Student timeline (Naji 2026-05-04): articles, quizzes, audio etc.
    // are first-class lesson items — they should appear as siblings to
    // videos, not be hidden behind a video parent. Files WITH a
    // parent_file_id still nest under the parent video; files WITHOUT
    // one (orphan article / quiz / standalone audio) surface at the
    // top level.
    const videosById = new Map<string, Record<string, unknown>>();
    const topLevelNonVideos: Record<string, unknown>[] = [];
    const pendingRelatedFiles: Record<string, unknown>[] = [];
    const fileOrder: string[] = [];

    for (const lessonFile of lessonFiles) {
      const fileId = String(lessonFile.id);
      const attachmentType = normalizeAttachmentType((lessonFile.attachment_type ?? '').toLowerCase());
      const lessonType = toStringValue(lessonFile.lesson_type).toLowerCase();
      const isVideo = attachmentType === 'video' || lessonType === 'video';
      const parentFileId = toNullableString(lessonFile.parent_file_id);

      if (isVideo) {
        const fileData = await this.buildLessonFileData(lessonFile as unknown as Record<string, unknown>, lessonId, userId, courseId);
        fileData.sub_title = 'Video';
        fileData.related_files = [];
        videosById.set(fileId, fileData);
        fileOrder.push(`v:${fileId}`);
      } else if (parentFileId) {
        pendingRelatedFiles.push(lessonFile as unknown as Record<string, unknown>);
      } else {
        const fileData = await this.buildLessonFileData(lessonFile as unknown as Record<string, unknown>, lessonId, userId, courseId);
        fileData.sub_title = capitalize(attachmentType || lessonType || 'file');
        // Videos carry related_files; top-level articles/quizzes never set it,
        // so the key was absent for them. Flutter parses this as a List, and a
        // missing key reads as null — the documented crash mode. Always an
        // array (Naji/Ansaba convention), same as the video branch above.
        fileData.related_files = [];
        topLevelNonVideos.push(fileData);
        fileOrder.push(`n:${fileId}`);
      }
    }

    for (const relatedFile of pendingRelatedFiles) {
      const parentFileId = toNullableString(relatedFile.parent_file_id);
      if (!parentFileId) continue;
      const parentVideo = videosById.get(parentFileId);
      if (!parentVideo) continue;

      const relatedFileData = await this.buildLessonFileData(relatedFile, lessonId, userId, courseId);
      const attachmentType = toStringValue(relatedFile.attachment_type).toLowerCase();
      relatedFileData.sub_title = capitalize(attachmentType);

      const currentRelated = Array.isArray(parentVideo.related_files)
        ? (parentVideo.related_files as Record<string, unknown>[])
        : [];
      currentRelated.push(relatedFileData);
      parentVideo.related_files = currentRelated;
    }

    // Preserve original DB order across both buckets so the timeline
    // shows lesson items in the same sequence the admin authored them.
    const topLevelById = new Map(
      topLevelNonVideos.map((f) => [String(f.id), f]),
    );
    const ordered: Record<string, unknown>[] = [];
    for (const key of fileOrder) {
      const [kind, id] = key.split(':') as ['v' | 'n', string];
      const row = kind === 'v' ? videosById.get(id) : topLevelById.get(id);
      if (row) ordered.push(row);
    }

    // Majida 2026-07-31 — "PPTs are uploaded against each subject under course,
    // but not visible to student". buildLessonData (/course/get_lessons) already
    // appends Content Library assets, but the student player's lesson timeline
    // renders from THIS endpoint (/lesson_file/index), which only ever read
    // lesson_files. So lesson 143 returned its 2 articles + 1 quiz and dropped
    // Chapters 1-3 (content_asset documents) entirely. Append them here too, in
    // the same shape and order, so both entry points agree.
    const assetFiles = await this.getContentAssetFilesForLesson(
      lessonId,
      toStringValue(lesson.title),
      await this.getSubjectTitleById(lesson.subject_id),
      lessonFiles.map((f) => (f as unknown as Record<string, unknown>).title),
    );
    for (const asset of assetFiles) {
      // Match the grouped-index contract: every top-level row carries a
      // sub_title, and related_files must be an array (Flutter parses it as a
      // List and a null crashes it).
      asset.sub_title = capitalize(
        toStringValue(asset.attachment_type) || toStringValue(asset.lesson_type) || 'file',
      );
      asset.related_files = [];
      ordered.push(asset);
    }

    return ordered;
  }

  private async buildLessonVideoData(video: Record<string, unknown>, userId: string): Promise<Record<string, unknown>> {
    const lessonId = toStringValue(video.lesson_id);

    const lesson = await this.prisma.lesson.findFirst({
      where: {
        id: toIntId(lessonId),
        deleted_at: null,
      },
      select: {
        id: true,
        course_id: true,
      },
    });

    if (!lesson) {
      return {};
    }

    const courseId = idString(lesson.course_id);
    const purchaseStatus = await this.getUserPurchaseStatus(userId, courseId);

    // lesson_files_report does not exist in MySQL schema — report upload
    // gating is disabled until that feature is rewired.
    const free = purchaseStatus;
    const lockMessage = '';

    const attachment = await this.prisma.lesson_files.findFirst({
      where: {
        lesson_id: toIntId(lessonId),
        attachment_type: 'pdf',
        deleted_at: null,
      },
      select: { attachment: true },
      orderBy: { id: 'asc' },
    });

    const currentVideoId = toStringValue(video.id);

    // Naji UAT 2026-05-22 follow-up — buildLessonVideoData still emitted
    // `id` and `lesson_id` as strings; Flutter LessonVideo model expects
    // both as int and crashes with "type 'String' is not a subtype of
    // type 'int' of 'index'" when it indexes by id. Match the int shape
    // used elsewhere in this file (buildLessonData / buildLessonFileData).
    return {
      id: toNullableIntId(currentVideoId) ?? 0,
      title: toStringValue(video.title),
      lesson_id: toNullableIntId(lessonId) ?? 0,
      description: toStringValue(video.summary),
      duration: toStringValue(video.duration),
      video_type: toStringValue(video.video_type),
      video_url: toStringValue(video.video_url),
      download_url: toStringValue(video.download_url),
      thumbnail: this.toFileUrl(video.thumbnail),
      lesson_type: toStringValue(video.lesson_type),
      attachment_type: toStringValue(video.attachment_type),
      free,
      attachment_url: this.toFileUrl(attachment?.attachment),
      vimeo_access_token: '',
      is_submitted: '0',
      report_file: '',
      file_type: '',
      lock_message: lockMessage,
    };
  }

  async getLessonVideos(userId: string, lessonId: string): Promise<Record<string, unknown>[]> {
    const videos = await this.prisma.lesson_files.findMany({
      where: {
        lesson_id: toIntId(lessonId),
        attachment_type: 'url',
        deleted_at: null,
      },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });

    const response: Record<string, unknown>[] = [];
    for (const video of videos) {
      response.push(await this.buildLessonVideoData(video as unknown as Record<string, unknown>, userId));
    }

    return response;
  }

  private async buildLessonMaterialData(material: Record<string, unknown>, userId: string): Promise<Record<string, unknown>> {
    const lessonId = toStringValue(material.lesson_id);

    const lesson = await this.prisma.lesson.findFirst({
      where: {
        id: toIntId(lessonId),
        deleted_at: null,
      },
      select: { course_id: true },
    });

    const courseId = idString(lesson?.course_id);
    const purchaseStatus = courseId ? await this.getUserPurchaseStatus(userId, courseId) : 'off';

    // Naji UAT 2026-05-22 follow-up — same int-id fix for the material
    // builder so /lesson_file/index and friends do not crash the Flutter
    // mobile client.
    return {
      id: toNullableIntId(toStringValue(material.id)) ?? 0,
      title: toStringValue(material.title),
      lesson_id: toNullableIntId(lessonId) ?? 0,
      attachment: this.toFileUrl(material.attachment),
      thumbnail: this.toFileUrl(material.thumbnail),
      lesson_type: toStringValue(material.lesson_type),
      attachment_type: toStringValue(material.attachment_type),
      free: toStringValue(material.free) === 'on' ? 'on' : purchaseStatus,
    };
  }

  async getLessonMaterials(userId: string, filter: LessonMaterialFilter): Promise<Record<string, unknown>[]> {
    const lessonId = filter.lessonId ?? '';
    const subjectId = filter.subjectId ?? '';
    const courseId = filter.courseId ?? '';

    let lessonIds: number[] = [];
    if (lessonId !== '') {
      lessonIds = [toIntId(lessonId)];
    } else if (subjectId !== '') {
      lessonIds = await this.getSubjectLessonIds(subjectId);
    } else if (courseId !== '') {
      lessonIds = await this.getCourseLessonIds(courseId);
    }

    if (lessonIds.length === 0) {
      return [];
    }

    const materials = await this.prisma.lesson_files.findMany({
      where: {
        lesson_id: { in: lessonIds },
        attachment_type: 'pdf',
        deleted_at: null,
      },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });

    const materialData: Record<string, unknown>[] = [];
    for (const material of materials) {
      materialData.push(await this.buildLessonMaterialData(material as unknown as Record<string, unknown>, userId));
    }

    return materialData;
  }

  private async resolveCourseIdForLessonFile(lessonFileId: string): Promise<string | null> {
    const lessonFile = await this.prisma.lesson_files.findFirst({
      where: {
        id: toIntId(lessonFileId),
        deleted_at: null,
      },
      select: { lesson_id: true },
    });

    if (!lessonFile) {
      return null;
    }

    const lesson = await this.prisma.lesson.findFirst({
      where: {
        id: lessonFile.lesson_id,
        deleted_at: null,
      },
      select: { course_id: true },
    });

    return lesson?.course_id !== null && lesson?.course_id !== undefined ? String(lesson.course_id) : null;
  }

  // The student's most recently watched lesson file (powers "Resume Learning"
  // and deep-linking straight into the last video they were on). Optionally
  // scoped to one course. Returns null when there is no saved progress.
  async getLastWatchedLessonFile(
    userId: string,
    courseId?: string,
  ): Promise<{ courseId: string; lessonFileId: string; lessonId: string; title: string } | null> {
    const userIdInt = toNullableIntId(userId);
    if (userIdInt === null) return null;
    const courseIdInt = courseId ? toNullableIntId(courseId) : null;

    const row = await this.prisma.video_progress_status.findFirst({
      where: {
        user_id: userIdInt,
        deleted_at: null,
        lesson_file_id: { not: null },
        // We need a course to deep-link into; skip legacy null-course rows.
        course_id: courseIdInt !== null ? courseIdInt : { not: null },
      },
      // updated_at can be NULL on older create-only rows, so fall back to
      // created_at / id to pick the genuinely most-recent activity.
      orderBy: [{ updated_at: 'desc' }, { created_at: 'desc' }, { id: 'desc' }],
      select: { course_id: true, lesson_file_id: true },
    });
    if (!row || row.lesson_file_id === null) return null;

    const file = await this.prisma.lesson_files.findUnique({
      where: { id: row.lesson_file_id },
      select: { lesson_id: true, title: true },
    });

    return {
      courseId: row.course_id !== null ? String(row.course_id) : courseId ?? '',
      lessonFileId: String(row.lesson_file_id),
      lessonId: file?.lesson_id !== null && file?.lesson_id !== undefined ? String(file.lesson_id) : '',
      title: file?.title ?? '',
    };
  }

  async saveVideoProgress(userId: string, input: SaveVideoProgressInput): Promise<void> {
    const lessonFileId = input.lessonFileId;
    if (!lessonFileId) {
      return;
    }

    let courseId = input.courseId ?? '';
    if (!courseId) {
      const resolvedCourseId = await this.resolveCourseIdForLessonFile(lessonFileId);
      courseId = resolvedCourseId ?? '';
    }

    if (!courseId) {
      return;
    }

    const now = new Date();
    const userIdInt = toNullableIntId(userId);
    const courseIdInt = toNullableIntId(courseId);
    const lessonFileIdInt = toNullableIntId(lessonFileId);

    const existingProgress = await this.prisma.video_progress_status.findFirst({
      where: {
        user_id: userIdInt,
        lesson_file_id: lessonFileIdInt,
        course_id: courseIdInt,
        deleted_at: null,
      },
      select: {
        id: true,
        user_progress: true,
      },
      orderBy: { id: 'desc' },
    });

    const requestedProgressSeconds = parseTimeToSeconds(input.userProgress);
    const totalDurationSeconds = parseTimeToSeconds(input.lessonDuration);
    const graceSeconds = 5;
    const completed = requestedProgressSeconds + graceSeconds >= totalDurationSeconds;

    if (existingProgress) {
      const existingProgressSeconds = parseTimeToSeconds(timeColumnToString(existingProgress.user_progress));
      if (requestedProgressSeconds + graceSeconds > existingProgressSeconds) {
        await this.prisma.video_progress_status.update({
          where: { id: existingProgress.id },
          data: {
            total_duration: timeStringToDate(input.lessonDuration),
            user_progress: timeStringToDate(input.userProgress),
            status: completed ? 1 : 0,
            updated_by: toNullableIntId(userId),
            updated_at: now,
          },
        });
      }

      return;
    }

    await this.prisma.video_progress_status.create({
      data: {
        user_id: userIdInt,
        course_id: courseIdInt,
        lesson_file_id: lessonFileIdInt,
        total_duration: timeStringToDate(input.lessonDuration),
        user_progress: timeStringToDate(input.userProgress),
        status: completed ? 1 : 0,
        created_by: toNullableIntId(userId),
        created_at: now,
        // Set updated_at on create too so "last watched" ordering is reliable
        // (otherwise create-only rows have NULL updated_at and sort wrong).
        updated_at: now,
      },
    });
  }

  // Marks a document / article as opened (= completed) for the student.
  // Idempotent: one live material_progress_status row per (user, lesson file).
  async saveMaterialProgress(userId: string, input: SaveMaterialProgressInput): Promise<void> {
    const userIdInt = toNullableIntId(userId);
    const lessonFileIdInt = toNullableIntId(input.lessonFileId);
    if (userIdInt === null || lessonFileIdInt === null) {
      return;
    }

    const existing = await this.prisma.material_progress_status.findFirst({
      where: { user_id: userIdInt, lesson_file_id: lessonFileIdInt, deleted_at: null },
      select: { id: true },
    });
    if (existing) {
      return;
    }

    // Trust the file's own lesson, not the client's course_id; an unknown
    // lesson file is ignored.
    const courseId = await this.resolveCourseIdForLessonFile(input.lessonFileId);
    if (courseId === null) {
      return;
    }
    const now = new Date();
    await this.prisma.material_progress_status.create({
      data: {
        user_id: userIdInt,
        course_id: toNullableIntId(courseId),
        lesson_file_id: lessonFileIdInt,
        attachment_type: input.attachmentType || null,
        created_by: userIdInt,
        created_at: now,
        updated_at: now,
      },
    });
  }

  async getStreakData(userId: string, fromDate?: string, toDate?: string): Promise<Record<string, number> | null> {
    const user = await this.getUserById(userId);
    if (!user) {
      return null;
    }

    const courseId = user.course_id;
    if (!courseId) {
      return {
        total_streak: 0,
        current_streak: 0,
      };
    }

    const lessonIds = await this.getCourseLessonIds(String(courseId));
    if (lessonIds.length === 0) {
      return {
        total_streak: 0,
        current_streak: 0,
      };
    }

    const lessonVideoRows = await this.prisma.lesson_files.findMany({
      where: {
        lesson_id: { in: lessonIds },
        attachment_type: 'url',
        deleted_at: null,
      },
      select: { id: true },
    });

    const lessonVideoIds = lessonVideoRows.map((row) => row.id);

    if (lessonVideoIds.length === 0) {
      return {
        total_streak: 0,
        current_streak: 0,
      };
    }

    const from = toDateStringOrFallback(fromDate, DATE_FLOOR);
    const to = toDateStringOrFallback(toDate, DATE_FLOOR);
    const fromDateObj = new Date(from);
    const toDateObj = new Date(`${to}T23:59:59.999Z`);
    const todayStart = new Date(new Date().toISOString().slice(0, 10));
    const todayEnd = new Date(`${new Date().toISOString().slice(0, 10)}T23:59:59.999Z`);

    // Total streak (within range) + current streak (today) are independent
    // counts — use count() (no row transfer) and run them concurrently instead
    // of pulling every matching row twice, serially. Perf 2026-07-04.
    const [totalStreakCount, currentStreakCount] = await Promise.all([
      this.prisma.video_progress_status.count({
        where: {
          lesson_file_id: { in: lessonVideoIds },
          status: 1,
          deleted_at: null,
          OR: [
            { created_at: { gte: fromDateObj, lte: toDateObj } },
            { updated_at: { gte: fromDateObj, lte: toDateObj } },
          ],
        },
      }),
      this.prisma.video_progress_status.count({
        where: {
          lesson_file_id: { in: lessonVideoIds },
          status: 1,
          deleted_at: null,
          OR: [
            { created_at: { gte: todayStart, lte: todayEnd } },
            { updated_at: { gte: todayStart, lte: todayEnd } },
          ],
        },
      }),
    ]);

    return {
      total_streak: totalStreakCount * 10,
      current_streak: currentStreakCount * 10,
    };
  }

  // ── Admin Course CRUD ─────────────────────────────────────────────

  async listCoursesAdmin(): Promise<Record<string, unknown>[]> {
    const courses = await this.prisma.course.findMany({
      where: { deleted_at: null },
      orderBy: { created_at: 'desc' },
    });

    const courseIds = courses.map((c) => c.id);

    // Batch counts: subjects per course (via direct subject.course_id)
    const subjectCounts = courseIds.length > 0
      ? await this.prisma.subject.groupBy({
          by: ['course_id'],
          where: { course_id: { in: courseIds }, deleted_at: null },
          _count: { id: true },
        })
      : [];
    const subjectCountMap = new Map(
      subjectCounts.map((s) => [s.course_id, s._count?.id ?? 0] as const),
    );

    // Batch counts: enrolled students per course
    const enrolCounts = courseIds.length > 0
      ? await this.prisma.enrol.groupBy({
          by: ['course_id'],
          where: { course_id: { in: courseIds }, deleted_at: null },
          _count: { id: true },
        })
      : [];
    const enrolCountMap = new Map(
      enrolCounts.map((e) => [e.course_id, e._count?.id ?? 0] as const),
    );

    // Batch fetch categories
    const categoryIds = [...new Set(courses.map((c) => c.category_id).filter((v): v is number => v !== null))];
    const categories = categoryIds.length > 0
      ? await this.prisma.category.findMany({ where: { id: { in: categoryIds } }, select: { id: true, name: true } })
      : [];
    const categoryMap = new Map(categories.map((c) => [c.id, c.name ?? '']));

    return courses.map((course) => ({
      id: course.id,
      title: course.title,
      course_code: course.course_code ?? '',
      short_name: course.short_name ?? '',
      category_id: course.category_id ?? '',
      category_name: course.category_id !== null ? (categoryMap.get(course.category_id) ?? '') : '',
      status: course.status ?? 'active',
      price: course.price ?? 0,
      sale_price: course.sale_price ?? 0,
      duration: course.duration ?? '',
      level: course.level ?? '',
      version: course.version ?? '',
      total_learning_hours: course.total_learning_hours ?? null,
      language: course.language ?? '',
      is_free_course: course.is_free_course,
      thumbnail: this.toFileUrl(course.thumbnail),
      subject_count: subjectCountMap.get(course.id) ?? 0,
      enrolled_students: enrolCountMap.get(course.id) ?? 0,
      visibility: course.visibility ?? 'public',
      created_at: course.created_at?.toISOString() ?? '',
    }));
  }

  async getCourseAdmin(courseId: string): Promise<Record<string, unknown> | null> {
    const course = await this.prisma.course.findFirst({
      where: { id: toIntId(courseId), deleted_at: null },
    });

    if (!course) {
      return null;
    }

    return {
      id: course.id,
      title: course.title,
      course_code: course.course_code ?? '',
      short_name: course.short_name ?? '',
      label: course.label ?? '',
      category_id: course.category_id ?? '',
      status: course.status ?? 'active',
      price: course.price ?? 0,
      sale_price: course.sale_price ?? 0,
      total_amount: course.total_amount ?? 0,
      description: course.description ?? '',
      duration: course.duration ?? '',
      level: course.level ?? '',
      version: course.version ?? '',
      total_learning_hours: course.total_learning_hours ?? null,
      outcomes: course.outcomes ?? '',
      requirements: course.requirements ?? '',
      language: course.language ?? '',
      thumbnail: this.toFileUrl(course.thumbnail),
      course_icon: this.toFileUrl(course.course_icon),
      features: course.features ?? '',
      tags: this.parseCourseTags(course.meta_keywords),
      is_free_course: course.is_free_course,
      visibility: course.visibility ?? 'public',
      structure_type: course.structure_type ?? 1,
    };
  }

  // Marketing tags are stored as a JSON array in the legacy `meta_keywords`
  // column; tolerate a plain comma-separated string too (Naji 2026-06-08).
  private parseCourseTags(raw: unknown): string[] {
    const s = typeof raw === 'string' ? raw.trim() : '';
    if (!s) return [];
    try {
      const arr: unknown = JSON.parse(s);
      if (Array.isArray(arr)) return arr.map((t) => String(t).trim()).filter((t) => t !== '');
    } catch {
      return s.split(',').map((t) => t.trim()).filter((t) => t !== '');
    }
    return [];
  }

  async createCourse(actorUserId: string, input: AdminCourseInput): Promise<Record<string, unknown>> {
    const visibilityInt = toNullableIntId(input.visibility);
    const course = await this.prisma.course.create({
      data: {
        title: input.title,
        course_code: toNullableString(input.course_code),
        short_name: toNullableString(input.short_name),
        category_id: toNullableIntId(input.category_id),
        description: toNullableString(input.description),
        duration: toNullableString(input.duration),
        level: toNullableString(input.level),
        version: toNullableString(input.version),
        total_learning_hours: input.total_learning_hours ?? null,
        outcomes: toNullableString(input.outcomes),
        requirements: toNullableString(input.requirements),
        language: toNullableString(input.language),
        thumbnail: toNullableString(input.thumbnail),
        is_free_course: input.is_free_course ? 1 : 0,
        price: input.price ?? null,
        sale_price: input.sale_price ?? null,
        features: toNullableString(input.features),
        // Marketing tags → JSON in meta_keywords (unused legacy SEO column).
        meta_keywords: input.tags && input.tags.length > 0 ? JSON.stringify(input.tags) : null,
        label: toNullableString(input.label),
        status: input.status ?? 'active',
        visibility: visibilityInt,
        structure_type: input.structure_type === 2 ? 2 : 1,
        created_by: toNullableIntId(actorUserId),
        created_at: new Date(),
        updated_at: new Date(),
        deleted_at: null,
      },
    });

    return { id: course.id };
  }

  async updateCourse(actorUserId: string, courseId: string, input: AdminCourseInput): Promise<Record<string, unknown>> {
    const visibilityInt = toNullableIntId(input.visibility);
    await this.prisma.course.update({
      where: { id: toIntId(courseId) },
      data: {
        title: input.title,
        course_code: toNullableString(input.course_code),
        short_name: toNullableString(input.short_name),
        category_id: toNullableIntId(input.category_id),
        description: toNullableString(input.description),
        duration: toNullableString(input.duration),
        level: toNullableString(input.level),
        version: toNullableString(input.version),
        total_learning_hours: input.total_learning_hours ?? null,
        outcomes: toNullableString(input.outcomes),
        requirements: toNullableString(input.requirements),
        language: toNullableString(input.language),
        thumbnail: toNullableString(input.thumbnail),
        is_free_course: input.is_free_course ? 1 : 0,
        price: input.price ?? null,
        sale_price: input.sale_price ?? null,
        features: toNullableString(input.features),
        // Marketing tags → JSON in meta_keywords (unused legacy SEO column).
        meta_keywords: input.tags && input.tags.length > 0 ? JSON.stringify(input.tags) : null,
        label: toNullableString(input.label),
        status: input.status ?? 'active',
        visibility: visibilityInt,
        // Only touch structure_type when explicitly provided, so other callers
        // don't accidentally reset a Lesson-wise course to Subject-wise.
        ...(input.structure_type !== undefined ? { structure_type: input.structure_type === 2 ? 2 : 1 } : {}),
        updated_by: toNullableIntId(actorUserId),
        updated_at: new Date(),
      },
    });

    return { id: courseId };
  }

  async archiveCourse(actorUserId: string, courseId: string): Promise<void> {
    await this.prisma.course.update({
      where: { id: toIntId(courseId) },
      data: {
        status: 'archived',
        updated_by: toNullableIntId(actorUserId),
        updated_at: new Date(),
      },
    });
  }

  // ── Admin Subject CRUD ────────────────────────────────────────────

  async listCourseSubjectsAdmin(courseId: string): Promise<Record<string, unknown>[]> {
    const subjectIds = await this.loadSubjectIdsForCourse(courseId);
    if (subjectIds.length === 0) return [];

    const subjectRows = await this.prisma.subject.findMany({
      where: { id: { in: subjectIds }, deleted_at: null },
    });
    // Preserve pivot ordering.
    const subjectMap = new Map(subjectRows.map((s) => [s.id, s]));
    const subjects = subjectIds
      .map((id) => subjectMap.get(id))
      .filter((s): s is NonNullable<typeof s> => s !== undefined);

    const lessonCounts = await this.prisma.lesson.groupBy({
      by: ['subject_id'],
      where: { subject_id: { in: subjectIds }, deleted_at: null },
      _count: { id: true },
    });
    const lessonCountMap = new Map(
      lessonCounts.map((l) => [l.subject_id, l._count?.id ?? 0] as const),
    );

    // Count how many courses each subject is currently linked to via the
    // pivot, so the per-row "Remove" confirmation in the admin UI can say
    // "this is also linked to N other courses" instead of always
    // "permanently delete" (which was misleading after the M:N migration).
    const courseLinkCounts = await this.prisma.course_subject.groupBy({
      by: ['subject_id'],
      where: { subject_id: { in: subjectIds }, deleted_at: null },
      _count: { course_id: true },
    });
    const courseCountMap = new Map(
      courseLinkCounts.map((c) => [c.subject_id, c._count?.course_id ?? 0] as const),
    );

    return subjects.map((s) => ({
      id: s.id,
      title: s.title,
      subject_code: s.subject_code ?? '',
      short_name: s.short_name ?? '',
      subject_type: s.subject_type ?? '',
      duration_hours: s.duration_hours ?? null,
      version: s.version ?? '',
      description: s.description ?? '',
      learning_outcomes: s.learning_outcomes ?? '',
      skills_covered: s.skills_covered ?? '',
      assignment_max_marks: s.assignment_max_marks ?? null,
      assignment_pass_marks: s.assignment_pass_marks ?? null,
      examination_max_marks: s.examination_max_marks ?? null,
      examination_pass_marks: s.examination_pass_marks ?? null,
      project_max_marks: s.project_max_marks ?? null,
      project_pass_marks: s.project_pass_marks ?? null,
      viva_max_marks: s.viva_max_marks ?? null,
      viva_pass_marks: s.viva_pass_marks ?? null,
      status: s.status ?? 'draft',
      thumbnail: this.toFileUrl(s.thumbnail),
      order: s.order ?? 0,
      lesson_count: lessonCountMap.get(s.id) ?? 0,
      total_lessons: lessonCountMap.get(s.id) ?? 0, // QA spec alias
      course_count: courseCountMap.get(s.id) ?? 1,
      unlock_with_subject_id: s.unlock_with_subject_id ?? null,
    }));
  }

  async listAllSubjects(): Promise<Record<string, unknown>[]> {
    const subjects = await this.prisma.subject.findMany({
      where: { deleted_at: null },
      orderBy: { title: 'asc' },
    });

    if (subjects.length === 0) return [];

    const subjectIds = subjects.map((s) => s.id);
    const links = await this.prisma.course_subject.findMany({
      where: { subject_id: { in: subjectIds }, deleted_at: null },
      select: { course_id: true, subject_id: true, position: true },
    });

    const courseIds = [...new Set(links.map((l: { course_id: number }) => l.course_id))];
    const courses = courseIds.length
      ? await this.prisma.course.findMany({
          where: { id: { in: courseIds } },
          select: { id: true, title: true, deleted_at: true },
        })
      : [];
    const courseMap = new Map(courses.map((c) => [c.id, c]));

    // Group active courses by subject_id.
    const linksBySubject = new Map<number, Array<{ id: number; title: string }>>();
    for (const link of links) {
      const course = courseMap.get(link.course_id);
      if (!course || course.deleted_at !== null) continue;
      const list = linksBySubject.get(link.subject_id) ?? [];
      list.push({ id: course.id, title: course.title ?? '' });
      linksBySubject.set(link.subject_id, list);
    }

    // Naji UAT 2026-05-22 — previously we filtered out any subject that
    // wasn't linked to at least one course. That hid freshly-created
    // subjects (created via Admin > Subjects without picking a course)
    // even though the create succeeded — "Foundations of AI" and
    // "Generative AI for Lesson Design" both ghosted this way. Surface
    // every live subject; the courses column shows "—" until the admin
    // links them via Course > Add Subject.
    return subjects
      .map((s) => {
        const linked = linksBySubject.get(s.id) ?? [];
        const primary = linked[0];
        return {
          id: s.id,
          title: s.title,
          subject_code: s.subject_code,
          short_name: s.short_name,
          subject_type: s.subject_type,
          duration_hours: s.duration_hours,
          version: s.version,
          description: s.description ?? '',
          learning_outcomes: s.learning_outcomes,
          skills_covered: s.skills_covered,
          assignment_max_marks: s.assignment_max_marks,
          assignment_pass_marks: s.assignment_pass_marks,
          examination_max_marks: s.examination_max_marks,
          examination_pass_marks: s.examination_pass_marks,
          project_max_marks: s.project_max_marks,
          project_pass_marks: s.project_pass_marks,
          viva_max_marks: s.viva_max_marks,
          viva_pass_marks: s.viva_pass_marks,
          status: s.status,
          course_id: primary?.id ?? null,
          course_title: primary?.title ?? null,
          courses: linked,
          course_count: linked.length,
          unlock_with_subject_id: s.unlock_with_subject_id ?? null,
        };
      });
  }

  async addSubjectAdmin(actorUserId: string, input: AdminSubjectInput): Promise<Record<string, unknown>> {
    const courseIdInt = toIntId(input.course_id);

    // Reject duplicate titles (case-insensitive, ignoring leading/trailing
    // whitespace). Subjects are globally unique by title — if a subject
    // already exists, the admin should "Link existing" instead of creating
    // a clone. The error includes the existing id so the UI can offer that.
    const trimmedTitle = input.title.trim();
    if (trimmedTitle) {
      const existing = await this.prisma.subject.findFirst({
        where: {
          deleted_at: null,
          title: { equals: trimmedTitle },
        },
        select: { id: true, title: true },
      });
      if (existing) {
        const err = new Error(
          `A subject titled "${existing.title}" already exists. Use "Link Existing Subject" to add it to this course instead.`,
        ) as Error & { existingSubjectId?: number };
        err.existingSubjectId = existing.id;
        throw err;
      }
    }

    const unlockWithSubjectId = await this.resolveUnlockWithSubjectId(input.unlock_with_subject_id, null);

    const maxOrder = await this.prisma.subject.aggregate({
      where: { course_id: courseIdInt, deleted_at: null },
      _max: { order: true },
    });
    const nextOrder = (maxOrder._max?.order ?? 0) + 1;

    const subject = await this.prisma.subject.create({
      data: {
        course_id: courseIdInt,
        title: input.title,
        subject_code: toNullableString(input.subject_code),
        short_name: toNullableString(input.short_name),
        subject_type: toNullableString(input.subject_type),
        duration_hours: input.duration_hours ?? null,
        version: toNullableString(input.version),
        description: toNullableString(input.description),
        learning_outcomes: toNullableString(input.learning_outcomes),
        skills_covered: toNullableString(input.skills_covered),
        assignment_max_marks: input.assignment_max_marks ?? null,
        assignment_pass_marks: input.assignment_pass_marks ?? null,
        examination_max_marks: input.examination_max_marks ?? null,
        examination_pass_marks: input.examination_pass_marks ?? null,
        project_max_marks: input.project_max_marks ?? null,
        project_pass_marks: input.project_pass_marks ?? null,
        viva_max_marks: input.viva_max_marks ?? null,
        viva_pass_marks: input.viva_pass_marks ?? null,
        status: input.status ?? 'draft',
        order: nextOrder,
        free: 'off',
        ...(unlockWithSubjectId !== undefined ? { unlock_with_subject_id: unlockWithSubjectId } : {}),
        created_by: toNullableIntId(actorUserId),
        created_at: new Date(),
        updated_at: new Date(),
        deleted_at: null,
      },
    });

    // Mirror into the course_subject pivot so reads through the M:N
    // model see the new subject immediately. Naji UAT 2026-05-22 —
    // skip the pivot write when no course was supplied (courseIdInt=0
    // because the admin Subjects page doesn't require a course). The
    // standalone subject row is still created; admin links it to a
    // course separately via Course > Add Subject.
    if (courseIdInt > 0) {
    await this.prisma.course_subject.upsert({
      where: { course_id_subject_id: { course_id: courseIdInt, subject_id: subject.id } },
      create: {
        course_id: courseIdInt,
        subject_id: subject.id,
        position: nextOrder,
        created_by: toNullableIntId(actorUserId),
        created_at: new Date(),
      },
      update: {
        position: nextOrder,
        deleted_at: null,
        updated_by: toNullableIntId(actorUserId),
        updated_at: new Date(),
      },
    });
    }

    return { id: subject.id };
  }

  /** Link an existing subject to a course. Writes the link to the
   * course_subject pivot (M:N), and keeps subject.course_id in sync as a
   * denormalised "primary owner" pointer for any callers still reading it. */
  async linkSubjectToCourse(actorUserId: string, courseId: string, subjectId: string): Promise<Record<string, unknown>> {
    const courseIdInt = toIntId(courseId);
    const subjectIdInt = toIntId(subjectId);

    // Use the next position within the target course.
    const maxPos = await this.prisma.course_subject.aggregate({
      where: { course_id: courseIdInt, deleted_at: null },
      _max: { position: true },
    });
    const nextPos = (maxPos._max?.position ?? 0) + 1;

    await this.prisma.course_subject.upsert({
      where: { course_id_subject_id: { course_id: courseIdInt, subject_id: subjectIdInt } },
      create: {
        course_id: courseIdInt,
        subject_id: subjectIdInt,
        position: nextPos,
        created_by: toNullableIntId(actorUserId),
        created_at: new Date(),
      },
      update: {
        deleted_at: null,
        position: nextPos,
        updated_by: toNullableIntId(actorUserId),
        updated_at: new Date(),
      },
    });

    // Dual-write subject.course_id only when it's currently null/unset, to
    // avoid stomping a primary owner that other links depend on.
    const current = await this.prisma.subject.findUnique({
      where: { id: subjectIdInt },
      select: { course_id: true },
    });
    if (current && (current.course_id === null || current.course_id === undefined)) {
      await this.prisma.subject.update({
        where: { id: subjectIdInt },
        data: {
          course_id: courseIdInt,
          updated_by: toNullableIntId(actorUserId),
          updated_at: new Date(),
        },
      });
    }

    return { id: subjectId };
  }

  /** Unlink a subject from a course. Soft-deletes the pivot row; clears
   * subject.course_id only if that was its primary-owner course (so other
   * pivot links to the same subject remain intact). */
  async unlinkSubjectFromCourse(actorUserId: string, courseId: string, subjectId: string): Promise<void> {
    const courseIdInt = toIntId(courseId);
    const subjectIdInt = toIntId(subjectId);

    await this.prisma.course_subject.update({
      where: { course_id_subject_id: { course_id: courseIdInt, subject_id: subjectIdInt } },
      data: {
        deleted_at: new Date(),
        updated_by: toNullableIntId(actorUserId),
        updated_at: new Date(),
      },
    });

    const current = await this.prisma.subject.findUnique({
      where: { id: subjectIdInt },
      select: { course_id: true },
    });
    if (current && current.course_id === courseIdInt) {
      // Repoint to any remaining linked course, else clear.
      const remaining = await this.prisma.course_subject.findFirst({
        where: { subject_id: subjectIdInt, deleted_at: null },
        orderBy: { position: 'asc' },
        select: { course_id: true },
      });
      await this.prisma.subject.update({
        where: { id: subjectIdInt },
        data: {
          course_id: remaining?.course_id ?? null,
          updated_by: toNullableIntId(actorUserId),
          updated_at: new Date(),
        },
      });
    }
  }

  async editSubjectAdmin(actorUserId: string, subjectId: string, input: AdminSubjectInput): Promise<void> {
    const subjectIdInt = toIntId(subjectId);

    // Prevent renaming a subject to a title another active subject already
    // uses (case-insensitive, trimmed). Same intent as addSubjectAdmin's
    // uniqueness check.
    const trimmedTitle = input.title.trim();
    if (trimmedTitle) {
      const collision = await this.prisma.subject.findFirst({
        where: {
          deleted_at: null,
          id: { not: subjectIdInt },
          title: { equals: trimmedTitle },
        },
        select: { id: true, title: true },
      });
      if (collision) {
        throw new Error(
          `Another subject is already titled "${collision.title}". Pick a different name or merge the two manually.`,
        );
      }
    }

    const unlockWithSubjectId = await this.resolveUnlockWithSubjectId(input.unlock_with_subject_id, subjectIdInt);

    await this.prisma.subject.update({
      where: { id: subjectIdInt },
      data: {
        title: input.title,
        subject_code: toNullableString(input.subject_code),
        short_name: toNullableString(input.short_name),
        subject_type: toNullableString(input.subject_type),
        duration_hours: input.duration_hours ?? null,
        version: toNullableString(input.version),
        description: toNullableString(input.description),
        learning_outcomes: toNullableString(input.learning_outcomes),
        skills_covered: toNullableString(input.skills_covered),
        assignment_max_marks: input.assignment_max_marks ?? null,
        assignment_pass_marks: input.assignment_pass_marks ?? null,
        examination_max_marks: input.examination_max_marks ?? null,
        examination_pass_marks: input.examination_pass_marks ?? null,
        project_max_marks: input.project_max_marks ?? null,
        project_pass_marks: input.project_pass_marks ?? null,
        viva_max_marks: input.viva_max_marks ?? null,
        viva_pass_marks: input.viva_pass_marks ?? null,
        ...(input.status ? { status: input.status } : {}),
        ...(input.order != null ? { order: input.order } : {}),
        ...(unlockWithSubjectId !== undefined ? { unlock_with_subject_id: unlockWithSubjectId } : {}),
        updated_by: toNullableIntId(actorUserId),
        updated_at: new Date(),
      },
    });
  }

  /**
   * Validate the "Unlocks together with" partner. Returns undefined when the
   * caller did not send the field (leave the stored value untouched), null to
   * clear it, or the partner's id. A subject cannot partner itself, and the
   * partner must be a live subject.
   */
  private async resolveUnlockWithSubjectId(
    raw: string | undefined,
    ownSubjectId: number | null,
  ): Promise<number | null | undefined> {
    if (raw === undefined) return undefined;
    const partnerId = toNullableIntId(raw.trim());
    if (partnerId === null || partnerId <= 0) return null;
    if (ownSubjectId !== null && partnerId === ownSubjectId) {
      throw new Error('A subject cannot unlock together with itself.');
    }
    const partner = await this.prisma.subject.findFirst({
      where: { id: partnerId, deleted_at: null },
      select: { id: true },
    });
    if (partner) return partner.id;
    // The partner was deleted after it was chosen (here or in the legacy PHP
    // admin, which shares this table). The form echoes the stored id back, so
    // refusing would block every unrelated edit of this subject — drop the
    // dead link instead. A newly picked id that doesn't exist is still an error.
    if (ownSubjectId !== null) {
      const current = await this.prisma.subject.findFirst({
        where: { id: ownSubjectId },
        select: { unlock_with_subject_id: true },
      });
      if (current?.unlock_with_subject_id === partnerId) return null;
    }
    throw new Error('The subject chosen for "Unlocks together with" no longer exists.');
  }

  async deleteSubjectAdmin(actorUserId: string, subjectId: string, courseId?: string): Promise<void> {
    const subjectIdInt = toIntId(subjectId);
    const now = new Date();

    // When invoked from a per-course Subjects page, courseId is supplied —
    // we only unlink that specific course/subject pivot. If the subject is
    // still linked to other active courses we leave its global record
    // alone (Naji 2026-04-30: removing a subject from one course must not
    // delete it from the others). Only when no other links remain do we
    // soft-delete the subject row.
    const courseIdInt = courseId ? toNullableIntId(courseId) : null;

    if (courseIdInt !== null) {
      await this.prisma.course_subject.updateMany({
        where: {
          course_id: courseIdInt,
          subject_id: subjectIdInt,
          deleted_at: null,
        },
        data: {
          deleted_at: now,
          updated_by: toNullableIntId(actorUserId),
          updated_at: now,
        },
      });

      const remainingLinks = await this.prisma.course_subject.count({
        where: { subject_id: subjectIdInt, deleted_at: null },
      });

      // Keep subject.course_id in sync with the remaining canonical owner
      // so callers that still read the legacy column see something valid.
      const remaining = remainingLinks > 0
        ? await this.prisma.course_subject.findFirst({
            where: { subject_id: subjectIdInt, deleted_at: null },
            orderBy: { position: 'asc' },
            select: { course_id: true },
          })
        : null;

      await this.prisma.subject.update({
        where: { id: subjectIdInt },
        data: {
          course_id: remaining?.course_id ?? null,
          updated_by: toNullableIntId(actorUserId),
          updated_at: now,
          ...(remainingLinks === 0 ? { deleted_by: toNullableIntId(actorUserId), deleted_at: now } : {}),
        },
      });
      return;
    }

    // No courseId supplied (global delete from the standalone Subjects
    // page): soft-delete the subject and all its pivot rows.
    await this.prisma.$transaction([
      this.prisma.course_subject.updateMany({
        where: { subject_id: subjectIdInt, deleted_at: null },
        data: { deleted_at: now, updated_by: toNullableIntId(actorUserId), updated_at: now },
      }),
      this.prisma.subject.update({
        where: { id: subjectIdInt },
        data: {
          deleted_by: toNullableIntId(actorUserId),
          deleted_at: now,
        },
      }),
    ]);
  }

  // ── Admin Lesson CRUD ─────────────────────────────────────────────

  /** Flat list of every active lesson with course + subject + file-count
   * denormalised for the new Lessons table view (Naji 2026-04-30 — wants
   * the Lessons section to look like Subjects + Content Library, not the
   * step-by-step builder). Filters out lessons whose parent subject or
   * parent course has been soft-deleted. */
  async listAllLessonsAdmin(): Promise<Record<string, unknown>[]> {
    const lessons = await this.prisma.lesson.findMany({
      where: { deleted_at: null },
      orderBy: [{ updated_at: 'desc' }, { id: 'desc' }],
    });
    if (lessons.length === 0) return [];

    const subjectIds = [
      ...new Set(lessons.map((l) => l.subject_id).filter((id): id is number => id !== null && id !== undefined)),
    ];
    const lessonIds = lessons.map((l) => l.id);

    // Pull every active course_subject pivot row for the lessons' parent
    // subjects in one go. After the M:N migration a single subject is
    // linked to multiple courses, so the same lesson effectively appears
    // in every linked course (Naji 2026-04-30 — wants this to be visible
    // in the Lessons list).
    const [subjects, pivotRows, fileCounts] = await Promise.all([
      subjectIds.length
        ? this.prisma.subject.findMany({
            where: { id: { in: subjectIds } },
            select: { id: true, title: true, deleted_at: true },
          })
        : Promise.resolve([] as Array<{ id: number; title: string | null; deleted_at: Date | null }>),
      subjectIds.length
        ? this.prisma.course_subject.findMany({
            where: { subject_id: { in: subjectIds }, deleted_at: null },
            select: { subject_id: true, course_id: true, position: true },
          })
        : Promise.resolve([] as Array<{ subject_id: number; course_id: number; position: number | null }>),
      this.prisma.lesson_files.groupBy({
        by: ['lesson_id'],
        where: { lesson_id: { in: lessonIds }, deleted_at: null },
        _count: { id: true },
      }),
    ]);

    const allCourseIds = [...new Set(pivotRows.map((p) => p.course_id))];
    const courses = allCourseIds.length
      ? await this.prisma.course.findMany({
          where: { id: { in: allCourseIds } },
          select: { id: true, title: true, deleted_at: true },
        })
      : [];

    const subjectMap = new Map(subjects.map((s) => [s.id, s]));
    const courseMap = new Map(courses.map((c) => [c.id, c]));
    const fileCountMap = new Map(
      fileCounts.map((f) => [f.lesson_id, f._count?.id ?? 0] as const),
    );

    // Group every active course (pivot → course) by subject_id, skipping
    // courses that are themselves soft-deleted.
    const coursesBySubject = new Map<number, Array<{ id: number; title: string }>>();
    for (const p of pivotRows) {
      const c = courseMap.get(p.course_id);
      if (!c || c.deleted_at !== null) continue;
      const list = coursesBySubject.get(p.subject_id) ?? [];
      list.push({ id: c.id, title: c.title ?? '' });
      coursesBySubject.set(p.subject_id, list);
    }

    return lessons
      .filter((l) => {
        const sub = l.subject_id !== null && l.subject_id !== undefined ? subjectMap.get(l.subject_id) : undefined;
        // A lesson must have a non-deleted parent subject AND that subject
        // must be linked to at least one active course; otherwise the
        // lesson is unreachable.
        if (!sub || sub.deleted_at !== null) return false;
        return (coursesBySubject.get(sub.id)?.length ?? 0) > 0;
      })
      .map((l) => {
        const sub = subjectMap.get(l.subject_id!);
        const linkedCourses = coursesBySubject.get(l.subject_id!) ?? [];
        const primary = linkedCourses[0];
        return {
          id: l.id,
          title: l.title,
          summary: l.summary ?? '',
          thumbnail: this.toFileUrl(l.thumbnail),
          order: l.order ?? 0,
          free: l.free ?? 'off',
          // Keep course_id / course_title for back-compat (first linked
          // course); courses[] is the M:N truth.
          course_id: primary?.id ?? null,
          course_title: primary?.title ?? '',
          courses: linkedCourses,
          course_count: linkedCourses.length,
          subject_id: l.subject_id,
          subject_title: sub?.title ?? '',
          files_count: fileCountMap.get(l.id) ?? 0,
          created_at: l.created_at,
          updated_at: l.updated_at,
        };
      });
  }

  async listLessonsAdmin(subjectId: string): Promise<Record<string, unknown>[]> {
    const lessons = await this.prisma.lesson.findMany({
      where: { subject_id: toNullableIntId(subjectId), deleted_at: null },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });

    const lessonIds = lessons.map((l) => l.id);
    const fileCounts = lessonIds.length > 0
      ? await this.prisma.lesson_files.groupBy({
          by: ['lesson_id'],
          where: { lesson_id: { in: lessonIds }, deleted_at: null },
          _count: { id: true },
        })
      : [];
    const fileCountMap = new Map(
      fileCounts.map((f) => [f.lesson_id, f._count?.id ?? 0] as const),
    );

    return lessons.map((l) => ({
      id: l.id,
      title: l.title,
      summary: l.summary ?? '',
      free: l.free ?? 'off',
      thumbnail: this.toFileUrl(l.thumbnail),
      order: l.order ?? 0,
      course_id: l.course_id,
      subject_id: l.subject_id,
      files_count: fileCountMap.get(l.id) ?? 0,
    }));
  }

  async addLessonAdmin(actorUserId: string, input: AdminLessonInput): Promise<Record<string, unknown>> {
    // Subject-wise: subject_id set (course derived from the subject).
    // Lesson-wise: subject_id omitted → lesson attaches directly to course_id.
    const subjectIdInt = input.subject_id ? toNullableIntId(input.subject_id) : null;

    let courseId = toNullableIntId(input.course_id);
    if (courseId === null && subjectIdInt !== null) {
      // Derive course_id from the subject itself (subject owns the course_id).
      const subjectRow = await this.prisma.subject.findFirst({
        where: { id: subjectIdInt, deleted_at: null },
        select: { course_id: true },
      });
      courseId = subjectRow?.course_id ?? null;
    }
    if (courseId === null) {
      throw new Error('A course (or subject) is required to add a lesson.');
    }

    // Risha 2026-09-09 — refuse a duplicate chapter name inside a subject.
    // Older Content Library rows are attached to a chapter by NAME, and the
    // student player resolves that per chapter, so two chapters sharing a name
    // serve the same content under both. Subject 27 already carries one such
    // pair and it is exactly why "the heading is different from the content
    // added inside it".
    const newTitle = (input.title ?? '').trim();
    if (subjectIdInt !== null && newTitle !== '') {
      const clash = await this.prisma.lesson.findFirst({
        where: { subject_id: subjectIdInt, title: newTitle, deleted_at: null },
        select: { id: true },
      });
      if (clash) {
        throw new Error(
          `This subject already has a chapter called "${newTitle}". `
          + 'Two chapters with the same name cause content to appear under both for students. '
          + 'Please use a different name.',
        );
      }
    }

    // Next display order — within the subject (subject-wise) or within the
    // course's subjectless lessons (lesson-wise).
    const maxOrder = await this.prisma.lesson.aggregate({
      where: subjectIdInt !== null
        ? { subject_id: subjectIdInt, deleted_at: null }
        : { course_id: courseId, subject_id: null, deleted_at: null },
      _max: { order: true },
    });

    const lesson = await this.prisma.lesson.create({
      data: {
        course_id: courseId,
        subject_id: subjectIdInt,
        title: input.title,
        summary: toNullableString(input.summary),
        free: input.free ? 'on' : 'off',
        order: (maxOrder._max?.order ?? 0) + 1,
        created_by: toNullableIntId(actorUserId),
        created_at: new Date(),
        updated_at: new Date(),
      },
    });

    return { id: lesson.id };
  }

  /**
   * Lessons that can be ATTACHED (cloned) into a course — both subject-wise
   * lessons (resolved to their course via the course_subject pivot) and
   * lesson-wise lessons (resolved directly via lesson.course_id). Distinct
   * from listAllLessonsAdmin (subject-wise only) which powers the standalone
   * Lessons table. Lessons already on `excludeCourseId` (lesson-wise) are
   * omitted to keep the picker clean. Ishfaq 2026-06-24 — "cannot add
   * existing lessons".
   */
  async listAttachableLessonsAdmin(excludeCourseId?: string): Promise<Record<string, unknown>[]> {
    const excludeCourse = excludeCourseId ? toNullableIntId(excludeCourseId) : null;
    const lessons = await this.prisma.lesson.findMany({
      where: { deleted_at: null },
      orderBy: [{ updated_at: 'desc' }, { id: 'desc' }],
      take: 500,
    });
    if (lessons.length === 0) return [];

    const lessonIds = lessons.map((l) => l.id);
    const subjectIds = [
      ...new Set(lessons.map((l) => l.subject_id).filter((id): id is number => id != null)),
    ];
    const directCourseIds = [
      ...new Set(
        lessons
          .filter((l) => l.subject_id == null && l.course_id != null)
          .map((l) => l.course_id)
          .filter((id): id is number => id != null),
      ),
    ];

    const [subjects, pivotRows, fileCounts, assetCounts] = await Promise.all([
      subjectIds.length
        ? this.prisma.subject.findMany({ where: { id: { in: subjectIds } }, select: { id: true, title: true, deleted_at: true } })
        : Promise.resolve([] as Array<{ id: number; title: string | null; deleted_at: Date | null }>),
      subjectIds.length
        ? this.prisma.course_subject.findMany({ where: { subject_id: { in: subjectIds }, deleted_at: null }, select: { subject_id: true, course_id: true } })
        : Promise.resolve([] as Array<{ subject_id: number; course_id: number }>),
      this.prisma.lesson_files.groupBy({ by: ['lesson_id'], where: { lesson_id: { in: lessonIds }, deleted_at: null }, _count: { id: true } }),
      this.prisma.content_asset.groupBy({ by: ['lesson_id'], where: { lesson_id: { in: lessonIds }, deleted_at: null }, _count: { id: true } }),
    ]);

    const allCourseIds = [...new Set([...pivotRows.map((p) => p.course_id), ...directCourseIds])];
    const courses = allCourseIds.length
      ? await this.prisma.course.findMany({ where: { id: { in: allCourseIds } }, select: { id: true, title: true, deleted_at: true } })
      : [];

    const subjectMap = new Map(subjects.map((s) => [s.id, s] as const));
    const courseMap = new Map(courses.map((c) => [c.id, c] as const));
    const fileCountMap = new Map(fileCounts.map((f) => [f.lesson_id, f._count?.id ?? 0] as const));
    const assetCountMap = new Map<number, number>();
    for (const a of assetCounts) {
      if (a.lesson_id != null) assetCountMap.set(a.lesson_id, a._count?.id ?? 0);
    }
    const coursesBySubject = new Map<number, Array<{ id: number; title: string }>>();
    for (const p of pivotRows) {
      const c = courseMap.get(p.course_id);
      if (!c || c.deleted_at !== null) continue;
      const list = coursesBySubject.get(p.subject_id) ?? [];
      list.push({ id: c.id, title: c.title ?? '' });
      coursesBySubject.set(p.subject_id, list);
    }

    const out: Record<string, unknown>[] = [];
    for (const l of lessons) {
      const contentCount = (fileCountMap.get(l.id) ?? 0) + (assetCountMap.get(l.id) ?? 0);
      if (l.subject_id != null) {
        const sub = subjectMap.get(l.subject_id);
        if (!sub || sub.deleted_at !== null) continue;
        const linked = coursesBySubject.get(sub.id) ?? [];
        if (linked.length === 0) continue;
        const primary = linked[0];
        out.push({
          id: l.id, title: l.title, summary: l.summary ?? '', free: l.free ?? 'off',
          course_id: primary?.id ?? null, course_title: primary?.title ?? '',
          subject_id: l.subject_id, subject_title: sub.title ?? '', files_count: contentCount,
        });
      } else if (l.course_id != null) {
        if (excludeCourse !== null && l.course_id === excludeCourse) continue;
        const c = courseMap.get(l.course_id);
        if (!c || c.deleted_at !== null) continue;
        out.push({
          id: l.id, title: l.title, summary: l.summary ?? '', free: l.free ?? 'off',
          course_id: l.course_id, course_title: c.title ?? '',
          subject_id: null, subject_title: '', files_count: contentCount,
        });
      }
    }
    return out;
  }

  /**
   * Clone a lesson (and ALL its content) into a target course as a new
   * lesson-wise lesson. Non-destructive: the source lesson is untouched.
   * content_asset.lesson_id is a single-ownership FK, so its rows are
   * DEEP-COPIED (incl. quiz_question) rather than re-linked. master_lesson_id /
   * master_lesson_file_id record provenance. Ishfaq 2026-06-24.
   */
  async cloneLessonIntoAdmin(actorUserId: string, sourceLessonId: string, targetCourseId: string): Promise<Record<string, unknown>> {
    const srcId = toIntId(sourceLessonId);
    const courseId = toNullableIntId(targetCourseId);
    if (!srcId || courseId === null) throw new Error('Source lesson and target course are required.');
    const source = await this.prisma.lesson.findFirst({ where: { id: srcId, deleted_at: null } });
    if (!source) throw new Error('Source lesson not found.');
    const targetCourse = await this.prisma.course.findFirst({ where: { id: courseId, deleted_at: null }, select: { id: true } });
    if (!targetCourse) throw new Error('Target course not found.');

    const [files, assets] = await Promise.all([
      this.prisma.lesson_files.findMany({ where: { lesson_id: srcId, deleted_at: null }, orderBy: [{ order: 'asc' }, { id: 'asc' }] }),
      this.prisma.content_asset.findMany({ where: { lesson_id: srcId, deleted_at: null }, orderBy: [{ sort_order: 'asc' }, { id: 'asc' }] }),
    ]);
    const quizAssetIds = assets.filter((a) => a.asset_type === 'quiz').map((a) => a.id);
    const quizQuestions = quizAssetIds.length
      ? await this.prisma.quiz_question.findMany({ where: { asset_id: { in: quizAssetIds } }, orderBy: [{ sort_order: 'asc' }, { id: 'asc' }] })
      : [];
    const questionsByAsset = new Map<number, typeof quizQuestions>();
    for (const q of quizQuestions) {
      const list = questionsByAsset.get(q.asset_id) ?? [];
      list.push(q);
      questionsByAsset.set(q.asset_id, list);
    }

    const maxOrder = await this.prisma.lesson.aggregate({
      where: { course_id: courseId, subject_id: null, deleted_at: null },
      _max: { order: true },
    });
    const actor = toNullableIntId(actorUserId);
    const now = new Date();

    const newLessonId = await this.prisma.$transaction(async (tx) => {
      const newLesson = await tx.lesson.create({
        data: {
          course_id: courseId,
          subject_id: null,
          title: source.title,
          summary: source.summary,
          free: source.free ?? 'off',
          thumbnail: source.thumbnail,
          duration: source.duration,
          order: (maxOrder._max?.order ?? 0) + 1,
          master_lesson_id: source.id,
          created_by: actor,
          created_at: now,
          updated_at: now,
        },
      });

      if (files.length > 0) {
        // Batch insert — keeps the interactive transaction short for lessons
        // with many files (avoids the per-row round-trip / timeout cliff).
        await tx.lesson_files.createMany({
          data: files.map((f) => ({
            lesson_id: newLesson.id,
            master_lesson_file_id: f.id,
            topic_id: f.topic_id,
            languages: f.languages, // already valid JSON — copy verbatim (do not re-encode)
            parent_file_id: f.parent_file_id,
            video_id: f.video_id ?? 0,
            title: f.title,
            duration: f.duration,
            lesson_provider: f.lesson_provider ?? '',
            video_type: f.video_type,
            is_practice: f.is_practice,
            video_url: f.video_url,
            download_url: f.download_url,
            thumbnail: f.thumbnail ?? '',
            lesson_type: f.lesson_type,
            attachment: f.attachment,
            attachment_type: f.attachment_type,
            audio_file: f.audio_file,
            summary: f.summary,
            order: f.order,
            free: f.free,
            created_by: actor,
            created_at: now,
            updated_at: now,
          })),
        });

        // Copy the lesson-file quiz questions too. These live in the `quiz`
        // table (lesson_file_id) — a DIFFERENT store from the content_asset
        // quizzes (quiz_question.asset_id) copied below. Without this a cloned
        // lesson's quiz row exists but previews "No questions added to this quiz
        // yet" in the target course (Ishfaq 2026-07-15). createMany doesn't
        // return ids, so map each new row back to its source via the
        // master_lesson_file_id we just wrote.
        const srcQuizzes = await tx.quiz.findMany({
          where: { lesson_file_id: { in: files.map((f) => f.id) }, deleted_at: null },
          orderBy: { id: 'asc' },
        });
        if (srcQuizzes.length > 0) {
          const newFiles = await tx.lesson_files.findMany({
            where: { lesson_id: newLesson.id, deleted_at: null },
            select: { id: true, master_lesson_file_id: true },
          });
          const newIdBySrc = new Map<number, number>();
          for (const nf of newFiles) {
            if (nf.master_lesson_file_id != null) newIdBySrc.set(nf.master_lesson_file_id, nf.id);
          }
          const quizRows = srcQuizzes.flatMap((q) => {
            const newFileId = newIdBySrc.get(q.lesson_file_id);
            return newFileId === undefined ? [] : [{
              lesson_file_id: newFileId,
              master_quiz_id: q.id,
              question: q.question,
              question_type: q.question_type,
              answer_id: q.answer_id,
              answer_ids: q.answer_ids,
              answers: q.answers,
              created_by: actor,
              created_at: now,
              updated_at: now,
            }];
          });
          if (quizRows.length > 0) await tx.quiz.createMany({ data: quizRows });
        }
      }

      for (const a of assets) {
        const newAsset = await tx.content_asset.create({
          data: {
            title: a.title,
            summary: a.summary,
            asset_type: a.asset_type,
            subject_tag: a.subject_tag,
            lesson_tag: a.lesson_tag,
            lesson_id: newLesson.id,
            sort_order: a.sort_order,
            language: a.language,
            duration: a.duration,
            provider: a.provider,
            video_url: a.video_url,
            download_url: a.download_url,
            attachment: a.attachment,
            audio_file: a.audio_file,
            thumbnail: a.thumbnail,
            tags: a.tags,
            time_limit_seconds: a.time_limit_seconds,
            attempts_allowed: a.attempts_allowed,
            pass_marks: a.pass_marks,
            shuffle_questions: a.shuffle_questions,
            created_by: actor,
            created_at: now,
            updated_at: now,
          },
        });
        const qs = questionsByAsset.get(a.id) ?? [];
        if (qs.length > 0) {
          await tx.quiz_question.createMany({
            data: qs.map((q) => ({
              asset_id: newAsset.id,
              question: q.question,
              option_a: q.option_a,
              option_b: q.option_b,
              option_c: q.option_c,
              option_d: q.option_d,
              correct_answer: q.correct_answer,
              sort_order: q.sort_order,
              created_at: now,
              updated_at: now,
            })),
          });
        }
      }

      return newLesson.id;
    }, { timeout: 15000 });

    return { id: newLessonId };
  }

  /**
   * Existing lesson_files (across all lessons) that can be COPIED into a
   * lesson — powers the "add from another lesson" path in the per-lesson
   * content manager so documents that live only in lesson_files (e.g. another
   * course's uploads) are reusable. Quizzes are excluded (their questions live
   * in the legacy quiz table, not copied here). Ishfaq 2026-06-24 — "CART M
   * documents are not seen" in Attach-from-Library.
   */
  async listAttachableFilesAdmin(excludeLessonId?: string): Promise<Record<string, unknown>[]> {
    const excludeLesson = excludeLessonId ? toIntId(excludeLessonId) : 0;
    const files = await this.prisma.lesson_files.findMany({
      where: {
        deleted_at: null,
        lesson_type: { not: 'quiz' },
        ...(excludeLesson ? { lesson_id: { not: excludeLesson } } : {}),
      },
      orderBy: [{ id: 'desc' }],
      take: 1000,
    });
    if (files.length === 0) return [];

    const lessonIds = [...new Set(files.map((f) => f.lesson_id))];
    const lessons = await this.prisma.lesson.findMany({
      where: { id: { in: lessonIds } },
      select: { id: true, title: true, course_id: true, deleted_at: true },
    });
    const lessonMap = new Map(lessons.map((l) => [l.id, l] as const));
    const courseIds = [...new Set(lessons.map((l) => l.course_id).filter((id): id is number => id != null))];
    const courses = courseIds.length
      ? await this.prisma.course.findMany({ where: { id: { in: courseIds } }, select: { id: true, title: true } })
      : [];
    const courseMap = new Map(courses.map((c) => [c.id, c.title ?? ''] as const));

    const out: Record<string, unknown>[] = [];
    for (const f of files) {
      const l = lessonMap.get(f.lesson_id);
      if (!l || l.deleted_at !== null) continue;
      out.push({
        id: f.id,
        title: f.title ?? '',
        lesson_type: f.lesson_type ?? '',
        lesson_id: f.lesson_id,
        lesson_title: l.title ?? '',
        course_id: l.course_id,
        course_title: l.course_id != null ? (courseMap.get(l.course_id) ?? '') : '',
        attachment_url: this.toFileUrl(f.attachment),
        video_url: f.video_url ?? '',
        audio_url: this.toFileUrl(f.audio_file),
      });
    }
    return out;
  }

  /** Copy one existing lesson_files row into a target lesson (Ishfaq
   * 2026-06-24). Non-destructive — the source file stays put. */
  async copyLessonFileIntoAdmin(actorUserId: string, sourceFileId: string, targetLessonId: string): Promise<Record<string, unknown>> {
    const srcId = toIntId(sourceFileId);
    const lessonId = toIntId(targetLessonId);
    if (!srcId || !lessonId) throw new Error('Source file and target lesson are required.');
    const src = await this.prisma.lesson_files.findFirst({ where: { id: srcId, deleted_at: null } });
    if (!src) throw new Error('Source file not found.');
    const targetLesson = await this.prisma.lesson.findFirst({ where: { id: lessonId, deleted_at: null }, select: { id: true } });
    if (!targetLesson) throw new Error('Target lesson not found.');
    const maxOrder = await this.prisma.lesson_files.aggregate({
      where: { lesson_id: lessonId, deleted_at: null },
      _max: { order: true },
    });
    const now = new Date();
    const actor = toNullableIntId(actorUserId);
    const created = await this.prisma.lesson_files.create({
      data: {
        lesson_id: lessonId,
        master_lesson_file_id: src.id,
        topic_id: src.topic_id,
        languages: src.languages,
        parent_file_id: src.parent_file_id,
        video_id: src.video_id ?? 0,
        title: src.title,
        duration: src.duration,
        lesson_provider: src.lesson_provider ?? '',
        video_type: src.video_type,
        is_practice: src.is_practice,
        video_url: src.video_url,
        download_url: src.download_url,
        thumbnail: src.thumbnail ?? '',
        lesson_type: src.lesson_type,
        attachment: src.attachment,
        attachment_type: src.attachment_type,
        audio_file: src.audio_file,
        summary: src.summary,
        order: (maxOrder._max?.order ?? 0) + 1,
        free: src.free,
        created_by: actor,
        created_at: now,
        updated_at: now,
      },
    });

    // Copy the lesson-file quiz questions too. These live in the `quiz` table
    // (lesson_file_id) — a DIFFERENT store from content_asset quizzes
    // (quiz_question.asset_id). Without this the copied quiz row exists but
    // previews "No questions added to this quiz yet" (Ishfaq 2026-07-15).
    const srcQuizzes = await this.prisma.quiz.findMany({
      where: { lesson_file_id: src.id, deleted_at: null },
      orderBy: { id: 'asc' },
    });
    if (srcQuizzes.length > 0) {
      await this.prisma.quiz.createMany({
        data: srcQuizzes.map((q) => ({
          lesson_file_id: created.id,
          master_quiz_id: q.id,
          question: q.question,
          question_type: q.question_type,
          answer_id: q.answer_id,
          answer_ids: q.answer_ids,
          answers: q.answers,
          created_by: actor,
          created_at: now,
          updated_at: now,
        })),
      });
    }
    return { id: created.id };
  }

  // Lesson-wise admin builder: lessons attached directly to a course
  // (subject_id NULL). Mirror of listLessonsAdmin keyed by course_id.
  async listLessonsByCourse(courseId: string): Promise<Record<string, unknown>[]> {
    const lessons = await this.prisma.lesson.findMany({
      where: { course_id: toNullableIntId(courseId), subject_id: null, deleted_at: null },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });

    const lessonIds = lessons.map((l) => l.id);
    const fileCounts = lessonIds.length > 0
      ? await this.prisma.lesson_files.groupBy({
          by: ['lesson_id'],
          where: { lesson_id: { in: lessonIds }, deleted_at: null },
          _count: { id: true },
        })
      : [];
    const fileCountMap = new Map(fileCounts.map((f) => [f.lesson_id, f._count?.id ?? 0] as const));

    // Content Library items (content_asset) attached to a lesson also count as
    // content — without this the row badge shows "empty" after an admin tags
    // library items into a lesson-wise lesson (Naji 2026-06-24).
    const assetCounts = lessonIds.length > 0
      ? await this.prisma.content_asset.groupBy({
          by: ['lesson_id'],
          where: { lesson_id: { in: lessonIds }, deleted_at: null },
          _count: { id: true },
        })
      : [];
    const assetCountMap = new Map<number, number>();
    for (const a of assetCounts) {
      if (a.lesson_id != null) assetCountMap.set(a.lesson_id, a._count?.id ?? 0);
    }

    return lessons.map((l) => ({
      id: l.id,
      title: l.title,
      summary: l.summary ?? '',
      free: l.free ?? 'off',
      thumbnail: this.toFileUrl(l.thumbnail),
      order: l.order ?? 0,
      course_id: l.course_id,
      subject_id: l.subject_id,
      files_count: (fileCountMap.get(l.id) ?? 0) + (assetCountMap.get(l.id) ?? 0),
    }));
  }

  /**
   * Edit a chapter (lesson).
   *
   * Risha 2026-09-09 — "when I tried changing the heading name, the whole
   * content is getting rearranged or misplaced."
   *
   * That was literal. A Content Library row is attached to a chapter either by
   * the FK `content_asset.lesson_id` or, for everything imported before that
   * column existed, by MATCHING `lesson_tag` AGAINST THE CHAPTER TITLE. Both
   * readers do it — the admin tree AND the live student player. Renaming the
   * chapter therefore detached every title-matched row the instant the title
   * changed: the Lesson Builder items stayed (they are FK-linked) and the
   * Library items vanished, which is exactly what "rearranged or misplaced"
   * looks like. On production 301 of 382 library rows are attached this way.
   *
   * So a rename now ADOPTS its title-matched rows onto the FK first, inside the
   * same transaction, and only then writes the new title. After that the rows
   * are held by id and no future rename can shake them loose.
   */
  async editLessonAdmin(actorUserId: string, lessonId: string, input: AdminLessonInput): Promise<void> {
    const lessonIdInt = toIntId(lessonId);
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const current = await tx.lesson.findFirst({
        where: { id: lessonIdInt, deleted_at: null },
        select: { id: true, title: true, subject_id: true },
      });
      if (!current) throw new Error('Lesson not found');

      const oldTitle = (current.title ?? '').trim();
      const newTitle = (input.title ?? '').trim();
      const isRename = newTitle !== '' && newTitle !== oldTitle;

      if (isRename && current.subject_id !== null) {
        // Two live chapters sharing a name is itself the bug behind "the
        // heading is different from the content inside it": the student player
        // resolves a name-tagged row per chapter, so BOTH serve it. Renaming
        // INTO that state, or adopting while already in it, would silently move
        // content away from the twin for students. Refuse and say why.
        const clash = await tx.lesson.findFirst({
          where: { subject_id: current.subject_id, title: newTitle, deleted_at: null, NOT: { id: lessonIdInt } },
          select: { id: true },
        });
        if (clash) {
          throw new Error(
            `Another chapter in this subject is already called "${newTitle}". `
            + 'Two chapters with the same name cause content to appear under both for students. '
            + 'Please use a different name.',
          );
        }

        const subject = current.subject_id !== null
          ? await tx.subject.findFirst({ where: { id: current.subject_id }, select: { title: true } })
          : null;
        const subjectTitle = (subject?.title ?? '').trim();

        // Adopt ONLY when this chapter's name is unambiguous in the subject —
        // otherwise the rows belong to more than one chapter and a human has to
        // decide. Guarded on lesson_id NULL so a row already owned by another
        // chapter can never be stolen.
        if (oldTitle !== '' && subjectTitle !== '') {
          const twinsOnOldTitle = await tx.lesson.count({
            where: { subject_id: current.subject_id, title: oldTitle, deleted_at: null },
          });
          if (twinsOnOldTitle <= 1) {
            await tx.content_asset.updateMany({
              where: { lesson_id: null, deleted_at: null, subject_tag: subjectTitle, lesson_tag: oldTitle },
              data: { lesson_id: lessonIdInt, updated_at: now },
            });
          }
        }
      }

      await tx.lesson.update({
        where: { id: lessonIdInt },
        data: {
          title: input.title,
          // Only touch the summary when the caller actually sent one. The
          // Subject Detail dialog omits it, and coercing an absent field to ''
          // was silently blanking the chapter summary on every rename.
          ...(input.summary !== undefined ? { summary: toNullableString(input.summary) } : {}),
          free: input.free ? 'on' : 'off',
          ...(input.order != null ? { order: input.order } : {}),
          updated_by: toNullableIntId(actorUserId),
          updated_at: now,
        },
      });
    });
  }

  async deleteLessonAdmin(actorUserId: string, lessonId: string): Promise<void> {
    const lessonIdInt = toIntId(lessonId);
    await this.prisma.lesson.update({
      where: { id: lessonIdInt },
      data: {
        deleted_by: toNullableIntId(actorUserId),
        deleted_at: new Date(),
      },
    });
    // Release any Content Library items attached to this lesson so they return
    // to the library and can be re-attached elsewhere — otherwise they keep a
    // lesson_id pointing at a deleted lesson (Naji 2026-06-24).
    await this.prisma.content_asset.updateMany({
      where: { lesson_id: lessonIdInt, deleted_at: null },
      data: { lesson_id: null, sort_order: null, updated_at: new Date() },
    });
  }

  async reorderLessonsAdmin(lessonIds: string[]): Promise<void> {
    const updates = lessonIds.map((id, index) =>
      this.prisma.lesson.update({
        where: { id: toIntId(id) },
        data: { order: index + 1, updated_at: new Date() },
      }),
    );
    await this.prisma.$transaction(updates);
  }

  /** Reorder the subjects within a single course by writing new
   * course_subject.position values in the order provided. Each subject_id
   * must be linked to the given course (other links are left alone). */
  async reorderCourseSubjectsAdmin(courseId: string, subjectIds: string[]): Promise<void> {
    const courseIdInt = toIntId(courseId);
    const now = new Date();
    const updates = subjectIds.map((sid, index) =>
      this.prisma.course_subject.updateMany({
        where: {
          course_id: courseIdInt,
          subject_id: toIntId(sid),
          deleted_at: null,
        },
        data: { position: index + 1, updated_at: now },
      }),
    );
    await this.prisma.$transaction(updates);
  }

  /** Reorder lesson_files within a single lesson by writing new `order`
   * values in the order provided. */
  async reorderLessonFilesAdmin(lessonId: string, fileIds: string[]): Promise<void> {
    const lessonIdInt = toIntId(lessonId);
    const updates = fileIds.map((fid, index) =>
      this.prisma.lesson_files.updateMany({
        where: { id: toIntId(fid), lesson_id: lessonIdInt, deleted_at: null },
        data: { order: index + 1, updated_at: new Date() },
      }),
    );
    await this.prisma.$transaction(updates);
  }

  // ── Admin Lesson File CRUD ────────────────────────────────────────

  async listLessonFilesAdmin(lessonId: string): Promise<Record<string, unknown>[]> {
    const files = await this.prisma.lesson_files.findMany({
      where: { lesson_id: toIntId(lessonId), deleted_at: null },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });

    return files.map((f) => {
      // `languages` is stored as a JSON array (e.g. '["English"]'); the edit
      // form expects a single plain string, so surface the first entry.
      let language = '';
      const rawLang = typeof f.languages === 'string' ? f.languages.trim() : '';
      if (rawLang) {
        if (rawLang.startsWith('[')) {
          try {
            const arr = JSON.parse(rawLang) as unknown;
            if (Array.isArray(arr) && arr.length > 0) language = String(arr[0] ?? '').trim();
          } catch { language = rawLang; }
        } else {
          language = rawLang;
        }
      }
      return {
        id: f.id,
        lesson_id: f.lesson_id,
        title: f.title ?? '',
        summary: f.summary ?? '',
        duration: f.duration ?? '',
        lesson_type: f.lesson_type ?? '',
        video_url: f.video_url ?? '',
        attachment: f.attachment ?? '',
        // Full, viewable URLs so the admin can open the uploaded document / audio
        // — the raw `attachment` / `audio_file` are bare storage paths, not URLs.
        attachment_url: this.toFileUrl(f.attachment),
        audio_file: f.audio_file ?? '',
        audio_url: this.toFileUrl(f.audio_file),
        // thumbnail + language were previously omitted, so the edit form
        // populated them blank and Update silently wiped the saved values
        // (Naji 2026-06-24). Round-trip them through the edit dialog.
        thumbnail: f.thumbnail ?? '',
        language,
        free: f.free ?? 'off',
        order: f.order ?? 0,
        attachment_type: f.attachment_type ?? '',
      };
    });
  }

  async addLessonFileAdmin(actorUserId: string, input: AdminLessonFileInput): Promise<Record<string, unknown>> {
    const lessonIdInt = toIntId(input.lesson_id);
    const maxOrder = await this.prisma.lesson_files.aggregate({
      where: { lesson_id: lessonIdInt, deleted_at: null },
      _max: { order: true },
    });

    // Ishfaq UAT 2026-05-22 — lesson_files.languages has a MySQL CHECK
    // constraint (json_valid(languages)) at the DB level — the schema
    // column is LongText so Prisma can't enforce it, but any insert
    // with a plain string blows up with MySQL error 4025. Wrap the
    // form's single-language value in a JSON array, matching the
    // legacy PHP LMS behaviour. Same pattern as practice_attempt
    // lesson_id / question_id columns elsewhere in the codebase.
    const file = await this.prisma.lesson_files.create({
      data: {
        lesson_id: lessonIdInt,
        title: input.title ?? null,
        summary: toNullableString(input.summary),
        duration: toNullableString(input.duration),
        lesson_type: input.lesson_type ?? null,
        video_url: toNullableString(input.video_url),
        attachment: toNullableString(input.attachment),
        audio_file: toNullableString(input.audio_file),
        thumbnail: toNullableString(input.thumbnail) ?? '',
        languages: toLanguagesJson(input.language),
        free: input.free ? 'on' : 'off',
        order: (maxOrder._max?.order ?? 0) + 1,
        lesson_provider: '',
        created_by: toNullableIntId(actorUserId),
        created_at: new Date(),
        updated_at: new Date(),
      },
    });

    return { id: file.id };
  }

  async editLessonFileAdmin(actorUserId: string, fileId: string, input: AdminLessonFileInput): Promise<void> {
    const fileIdInt = toIntId(fileId);
    const now = new Date();
    const data: Record<string, unknown> = {
      title: input.title ?? null,
      summary: toNullableString(input.summary),
      duration: toNullableString(input.duration),
      lesson_type: input.lesson_type ?? null,
      video_url: toNullableString(input.video_url),
      attachment: toNullableString(input.attachment),
      audio_file: toNullableString(input.audio_file),
      free: input.free ? 'on' : 'off',
      updated_by: toNullableIntId(actorUserId),
      updated_at: new Date(),
    };
    if (input.thumbnail !== undefined) data.thumbnail = input.thumbnail;
    // Ishfaq UAT 2026-05-22 — same json_valid(languages) CHECK as create.
    if (input.language !== undefined) data.languages = toLanguagesJson(input.language);
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.lesson_files.findFirst({
        where: { id: fileIdInt },
        select: { lesson_id: true, title: true },
      });
      await tx.lesson_files.update({ where: { id: fileIdInt }, data });
      const newTitle = (input.title ?? '').trim();
      if (current && newTitle !== '' && newTitle !== (current.title ?? '').trim()) {
        await this.carryLessonFileMirrors(tx, {
          fileId: fileIdInt,
          lessonId: current.lesson_id,
          oldTitle: current.title ?? '',
          newTitle,
          actorUserId,
          now,
        });
      }
    });
  }

  /**
   * Rename ONE Lesson Builder file and nothing else (Risha 2026-09-23: "why
   * are we not able to change the name of the file that shows Lesson Builder").
   * The Subject Detail page had no way to do it, and the full edit route above
   * rewrites every column from the request, so a title-only call through it
   * would blank the video, attachment and summary.
   */
  async renameLessonFileAdmin(actorUserId: string, fileId: string, title: string): Promise<Record<string, unknown>> {
    const fileIdInt = toNullableIntId(fileId);
    const newTitle = title.trim();
    if (fileIdInt === null || fileIdInt <= 0) throw new Error('Lesson file id is required.');
    if (newTitle === '') throw new Error('Please enter a name.');
    if (newTitle.length > 255) throw new Error('The name must be 255 characters or fewer.');
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.lesson_files.findFirst({
        where: { id: fileIdInt, deleted_at: null },
        select: { id: true, lesson_id: true, title: true },
      });
      if (!current) throw new Error('This Lesson Builder item no longer exists.');

      await tx.lesson_files.update({
        where: { id: fileIdInt },
        data: { title: newTitle, updated_by: toNullableIntId(actorUserId), updated_at: now },
      });
      const mirrorsRenamed = await this.carryLessonFileMirrors(tx, {
        fileId: fileIdInt,
        lessonId: current.lesson_id,
        oldTitle: current.title ?? '',
        newTitle,
        actorUserId,
        now,
      });
      return { id: fileIdInt, title: newTitle, mirrors_renamed: mirrorsRenamed };
    });
  }

  /**
   * Keep a renamed Lesson Builder file's Content Library mirrors in step.
   *
   * The 2026-04-30 backfill copied every lesson_files row into content_asset,
   * and the student player hides a library row only while its title matches a
   * Lesson Builder row in the same chapter (getContentAssetFilesForLesson). A
   * rename that left the copy on the OLD title would therefore make it appear to
   * students as an extra item the moment the rename saved. Candidates are found
   * exactly the way the student reader finds them (FK, or unlinked + name tags).
   * Skipped when another live Lesson Builder file in the chapter still carries
   * the old title, because the copy still mirrors that one.
   */
  private async carryLessonFileMirrors(
    tx: Prisma.TransactionClient,
    args: { fileId: number; lessonId: number; oldTitle: string; newTitle: string; actorUserId: string; now: Date },
  ): Promise<number> {
    if (args.oldTitle.trim() === args.newTitle) return 0;
    const mirrorIds = (await this.findLessonFileMirrors(tx, args.fileId, args.lessonId, args.oldTitle)).map((m) => m.id);
    if (mirrorIds.length === 0) return 0;

    const result = await tx.content_asset.updateMany({
      where: { id: { in: mirrorIds }, deleted_at: null },
      data: { title: args.newTitle, updated_by: toNullableIntId(args.actorUserId), updated_at: args.now },
    });
    return result.count;
  }

  /**
   * The live Content Library rows that mirror one Lesson Builder file: attached
   * to the same chapter BY ID, with the same normalised title — the rows the
   * student player hides behind it. Empty when the title is blank or another
   * live Lesson Builder file in the chapter still carries it, because then the
   * copy still mirrors that one.
   *
   * FK only, deliberately: a row attached by NAME (lesson_id NULL) is served in
   * every chapter sharing that name, so renaming or deleting it from here could
   * change what students see in a different chapter. Production has no
   * name-attached copies left (2026-09-09 backfill; re-checked 2026-09-24).
   */
  private async findLessonFileMirrors(
    tx: Prisma.TransactionClient,
    fileId: number,
    lessonId: number,
    title: string,
  ): Promise<Array<{ id: number; created_at: Date | null }>> {
    const key = normalizeContentTitle(title);
    if (key === '') return [];

    const siblings = await tx.lesson_files.findMany({
      where: { lesson_id: lessonId, deleted_at: null, NOT: { id: fileId } },
      select: { title: true },
    });
    if (siblings.some((f) => normalizeContentTitle(f.title) === key)) return [];

    const candidates = await tx.content_asset.findMany({
      where: { deleted_at: null, lesson_id: lessonId },
      select: { id: true, title: true, created_at: true },
    });
    return candidates
      .filter((a) => normalizeContentTitle(a.title) === key)
      .map((a) => ({ id: a.id, created_at: a.created_at }));
  }

  /**
   * Soft-delete a Lesson Builder file, and the hidden Content Library copies it
   * was hiding (Risha 2026-09-24 — "how can we delete the video named Meet Your
   * Trainer that's not written as duplicate against it?"). The student player
   * hides a copy only while the original's title is in the chapter, so deleting
   * the original alone would surface the copy — on production mostly an OLDER
   * Vimeo link, or a quiz missing questions — in its place.
   *
   * A copy created AFTER the file was last changed is KEPT: that is a newer
   * upload (the Foundation To IT "Chapter" PDFs of 2026-07-16 sit behind June
   * originals), and surfacing it is exactly what deleting the old original is
   * for. created_at only — the 2026-09-09 backfill bumped every copy's
   * updated_at, so updated_at would make every copy look newer.
   */
  async deleteLessonFileAdmin(actorUserId: string, fileId: string): Promise<Record<string, unknown>> {
    const fileIdInt = toNullableIntId(fileId);
    if (fileIdInt === null || fileIdInt <= 0) throw new Error('Lesson file id is required.');
    const now = new Date();
    const actor = toNullableIntId(actorUserId);

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.lesson_files.findFirst({
        where: { id: fileIdInt, deleted_at: null },
        select: { id: true, lesson_id: true, title: true, created_at: true, updated_at: true },
      });
      if (!current) throw new Error('This Lesson Builder item no longer exists.');

      // Read the copies BEFORE the original is gone, while it still anchors them.
      const mirrors = await this.findLessonFileMirrors(tx, fileIdInt, current.lesson_id, current.title ?? '');
      const fileChangedMs = Math.max(current.created_at?.getTime() ?? 0, current.updated_at?.getTime() ?? 0);
      const isNewer = (m: { created_at: Date | null }) =>
        fileChangedMs > 0 && m.created_at !== null && m.created_at.getTime() > fileChangedMs;
      const toDelete = mirrors.filter((m) => !isNewer(m)).map((m) => m.id);
      const kept = mirrors.filter(isNewer).map((m) => m.id);

      await tx.lesson_files.update({
        where: { id: fileIdInt },
        data: { deleted_by: actor, deleted_at: now },
      });
      const removed = toDelete.length > 0
        ? await tx.content_asset.updateMany({
            where: { id: { in: toDelete }, deleted_at: null },
            data: { deleted_by: actor, deleted_at: now },
          })
        : { count: 0 };
      return { id: fileIdInt, mirrors_deleted: removed.count, mirrors_kept: kept.length };
    });
  }

  // ── Quiz questions for lesson_files (lesson_type='quiz') ──────────────────

  /**
   * Returns the questions stored against a lesson_file. Output shape mirrors
   * what the lesson-builder dialog expects (question + 4 options + correct
   * letter A-D), parsed out of the legacy `quiz` table's JSON-encoded
   * `answers` column.
   *
   * answer_id is 0-based in the legacy DB (verified against prod 2026-05-01:
   * `["A","B","C","D"]` with answer_id=2 means option C). We surface
   * 'A'..'D'.
   */
  async listLessonQuizQuestions(lessonFileId: string): Promise<Record<string, unknown>[]> {
    const id = toIntId(lessonFileId);
    const rows = await this.prisma.quiz.findMany({
      where: { lesson_file_id: id, deleted_at: null },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => {
      let options: string[] = [];
      try {
        const parsed: unknown = r.answers ? JSON.parse(r.answers) : [];
        options = Array.isArray(parsed) ? parsed.map((x) => (typeof x === 'string' ? x : '')) : [];
      } catch {
        options = [];
      }
      while (options.length < 4) options.push('');
      const answerIdx = r.answer_id ?? 0;
      const correct = ['A', 'B', 'C', 'D'][Math.max(0, Math.min(3, answerIdx))] ?? 'A';
      return {
        id: String(r.id),
        question: r.question ?? '',
        option_a: options[0] ?? '',
        option_b: options[1] ?? '',
        option_c: options[2] ?? '',
        option_d: options[3] ?? '',
        correct_answer: correct,
      };
    });
  }

  /**
   * Atomically replaces all quiz questions for a lesson_file. Soft-deletes
   * existing rows, inserts the new set. Used by the lesson-builder dialog's
   * Save action and the bulk CSV import.
   */
  async replaceLessonQuizQuestions(
    actorUserId: string,
    lessonFileId: string,
    questions: ReadonlyArray<{
      question: string;
      option_a?: string;
      option_b?: string;
      option_c?: string;
      option_d?: string;
      correct_answer: string;
    }>,
  ): Promise<void> {
    const id = toIntId(lessonFileId);
    const actor = toNullableIntId(actorUserId);
    const now = new Date();
    // answer_id is stored 0-based in the legacy `quiz` table.
    const letterToIdx = (letter: string): number => {
      const i = ['A', 'B', 'C', 'D'].indexOf((letter || 'A').toUpperCase());
      return i >= 0 ? i : 0;
    };
    await this.prisma.$transaction(async (tx) => {
      // Soft-delete existing rows so attempt history can still resolve them.
      await tx.quiz.updateMany({
        where: { lesson_file_id: id, deleted_at: null },
        data: { deleted_at: now, deleted_by: actor },
      });
      if (questions.length === 0) return;
      await tx.quiz.createMany({
        data: questions.map((q) => ({
          lesson_file_id: id,
          question: q.question,
          question_type: 0,
          answer_id: letterToIdx(q.correct_answer),
          answers: JSON.stringify([q.option_a ?? '', q.option_b ?? '', q.option_c ?? '', q.option_d ?? '']),
          created_by: actor,
          created_at: now,
          updated_at: now,
        })),
      });
    });
  }

  // ─── Document Types (settings master list) ─────────────────────────────
  async listDocumentTypes(): Promise<Record<string, unknown>[]> {
    return this.prisma.document_types.findMany({
      where: { deleted_at: null },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    }) as Promise<Record<string, unknown>[]>;
  }

  async createDocumentType(actorUserId: string, label: string): Promise<Record<string, unknown>> {
    if (!label.trim()) return { status: 0, message: 'Label is required.' };
    const now = new Date();
    const created = await this.prisma.document_types.create({
      data: {
        label: label.trim(),
        position: 0,
        created_by: toNullableIntId(actorUserId),
        created_at: now,
        updated_at: now,
      },
    });
    return { status: 1, message: 'Document type added.', id: created.id };
  }

  async updateDocumentType(actorUserId: string, id: string, label: string): Promise<Record<string, unknown>> {
    if (!label.trim()) return { status: 0, message: 'Label is required.' };
    const now = new Date();
    await this.prisma.document_types.updateMany({
      where: { id: toIntId(id), deleted_at: null },
      data: { label: label.trim(), updated_by: toNullableIntId(actorUserId), updated_at: now },
    });
    return { status: 1, message: 'Document type updated.' };
  }

  async deleteDocumentType(actorUserId: string, id: string): Promise<Record<string, unknown>> {
    const now = new Date();
    await this.prisma.document_types.updateMany({
      where: { id: toIntId(id), deleted_at: null },
      data: { deleted_by: toNullableIntId(actorUserId), deleted_at: now },
    });
    // Also clear from any course pivots so courses stop referencing it.
    await this.prisma.course_required_documents.updateMany({
      where: { document_type_id: toIntId(id), deleted_at: null },
      data: { deleted_by: toNullableIntId(actorUserId), deleted_at: now },
    });
    return { status: 1, message: 'Document type removed.' };
  }

  async listCourseRequiredDocuments(courseId: string): Promise<Record<string, unknown>[]> {
    const cid = toNullableIntId(courseId);
    if (!cid) return [];
    const links = await this.prisma.course_required_documents.findMany({
      where: { course_id: cid, deleted_at: null },
      orderBy: [{ position: 'asc' }, { document_type_id: 'asc' }],
    });
    if (links.length === 0) return [];
    const docTypeIds = links.map((l) => l.document_type_id);
    const types = await this.prisma.document_types.findMany({
      where: { id: { in: docTypeIds }, deleted_at: null },
    });
    const typeMap = new Map(types.map((t) => [t.id, t]));
    return links.map((l) => {
      const t = typeMap.get(l.document_type_id);
      return {
        course_id: l.course_id,
        document_type_id: l.document_type_id,
        label: t?.label ?? `#${l.document_type_id}`,
        is_mandatory: l.is_mandatory,
        position: l.position ?? 0,
      };
    });
  }

  async setCourseRequiredDocuments(
    actorUserId: string,
    courseId: string,
    documentTypeIds: string[],
  ): Promise<Record<string, unknown>> {
    const cid = toNullableIntId(courseId);
    if (!cid) return { status: 0, message: 'Invalid course id.' };
    const now = new Date();
    const actor = toNullableIntId(actorUserId);
    const wantedIds = documentTypeIds
      .map((d) => toNullableIntId(d))
      .filter((n): n is number => n !== null && n !== undefined);

    await this.prisma.$transaction(async (tx) => {
      // Soft-delete any existing pivot rows not in the new set.
      await tx.course_required_documents.updateMany({
        where: {
          course_id: cid,
          deleted_at: null,
          ...(wantedIds.length > 0 ? { document_type_id: { notIn: wantedIds } } : {}),
        },
        data: { deleted_by: actor, deleted_at: now },
      });
      for (let i = 0; i < wantedIds.length; i++) {
        const docTypeId = wantedIds[i] as number;
        await tx.course_required_documents.upsert({
          where: { course_id_document_type_id: { course_id: cid, document_type_id: docTypeId } },
          create: {
            course_id: cid, document_type_id: docTypeId,
            position: i, is_mandatory: true,
            created_by: actor, created_at: now, updated_at: now,
          },
          update: {
            position: i, is_mandatory: true, deleted_at: null, deleted_by: null,
            updated_by: actor, updated_at: now,
          },
        });
      }
    });

    return { status: 1, message: 'Required documents updated.' };
  }
}
