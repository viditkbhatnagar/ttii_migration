import type { PrismaClient, Prisma } from '@prisma/client';
import { isLiveClassJoinOpen, liveClassJoinWindowFromColumns } from '@ttii/shared-types';

import type { AssessmentService as AssessmentServiceType } from '../assessment/assessment-service.js';
import type { ContentService as ContentServiceType } from '../content/content-service.js';

import { getPrismaClient } from '../data/prisma-client.js';
import { toLegacyFileUrl } from '../data/legacy-asset-url.js';
import { cohortIdsForCourse } from '../data/cohort-courses.js';

const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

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

function timeColumnToString(value: Date | string | null | undefined): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  const h = String(value.getUTCHours()).padStart(2, '0');
  const m = String(value.getUTCMinutes()).padStart(2, '0');
  const s = String(value.getUTCSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function toStringValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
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

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function stripHtml(value: string): string {
  return value.replace(/<[^>]*>/g, '');
}

function parseDateParts(value: unknown): { year: number; month: number; day: number } | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return {
      year: value.getFullYear(),
      month: value.getMonth() + 1,
      day: value.getDate(),
    };
  }

  const raw = toNullableString(value);
  if (!raw) {
    return null;
  }

  const directMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (directMatch) {
    const year = Number.parseInt(directMatch[1] ?? '0', 10);
    const month = Number.parseInt(directMatch[2] ?? '0', 10);
    const day = Number.parseInt(directMatch[3] ?? '0', 10);

    if (year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return {
    year: parsed.getFullYear(),
    month: parsed.getMonth() + 1,
    day: parsed.getDate(),
  };
}

function toDateOnly(value: unknown): string {
  const parts = parseDateParts(value);
  if (!parts) {
    return '';
  }

  const year = String(parts.year).padStart(4, '0');
  const month = String(parts.month).padStart(2, '0');
  const day = String(parts.day).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatLegacyDateDmy(value: unknown, separator = '-'): string {
  const parts = parseDateParts(value);
  if (!parts) {
    return '';
  }

  const day = String(parts.day).padStart(2, '0');
  const month = String(parts.month).padStart(2, '0');
  const year = String(parts.year).padStart(4, '0');
  return `${day}${separator}${month}${separator}${year}`;
}

function formatLegacyDateShortMonth(value: unknown): string {
  const parts = parseDateParts(value);
  if (!parts) {
    return '';
  }

  const monthLabel = MONTH_NAMES_SHORT[parts.month - 1] ?? '';
  const day = String(parts.day).padStart(2, '0');
  return `${day} ${monthLabel} ${parts.year}`;
}

function formatLegacyDateDayMonth(value: unknown): string {
  const parts = parseDateParts(value);
  if (!parts) {
    return '';
  }

  const monthLabel = MONTH_NAMES_LONG[parts.month - 1] ?? '';
  const day = String(parts.day).padStart(2, '0');
  return `${day} ${monthLabel}`;
}

function parseTimeParts(value: unknown): { hour: number; minute: number; second: number } | null {
  const raw = toNullableString(value);
  if (!raw) {
    return null;
  }

  const match = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!match) {
    return null;
  }

  const hour = Number.parseInt(match[1] ?? '0', 10);
  const minute = Number.parseInt(match[2] ?? '0', 10);
  const second = Number.parseInt(match[3] ?? '0', 10);

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    return null;
  }

  return {
    hour,
    minute,
    second,
  };
}

function formatLegacyTime(value: unknown): string {
  const parts = parseTimeParts(value);
  if (!parts) {
    return '';
  }

  const suffix = parts.hour >= 12 ? 'PM' : 'AM';
  const hour12 = parts.hour % 12 || 12;
  const hour = String(hour12).padStart(2, '0');
  const minute = String(parts.minute).padStart(2, '0');
  return `${hour}:${minute} ${suffix}`;
}

// Notifications written by the new LMS (Node, `new Date()`) hold real UTC
// instants; rows left from the PHP LMS hold an IST wall-clock time. The new LMS
// took over notification writes before this date, so anything older is legacy.
const NOTIFICATION_UTC_SINCE = Date.UTC(2026, 4, 1);
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** "25 Dec 2026, 10:30 AM" in India time, or '' when there is no date. */
export function formatNotificationDate(value: Date | null | undefined): string {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return '';
  const wall = value.getTime() >= NOTIFICATION_UTC_SINCE ? new Date(value.getTime() + IST_OFFSET_MS) : value;
  const hour24 = wall.getUTCHours();
  const hour12 = hour24 % 12 || 12;
  const minute = String(wall.getUTCMinutes()).padStart(2, '0');
  const month = MONTH_NAMES_SHORT[wall.getUTCMonth()] ?? '';
  return `${wall.getUTCDate()} ${month} ${wall.getUTCFullYear()}, ${hour12}:${minute} ${hour24 >= 12 ? 'PM' : 'AM'}`;
}

function toDateTimeEpoch(dateValue: unknown, timeValue: unknown): number | null {
  const date = toDateOnly(dateValue);
  const timeParts = parseTimeParts(timeValue);
  if (!date || !timeParts) {
    return null;
  }

  const dateMatch = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateMatch) {
    return null;
  }

  const year = Number.parseInt(dateMatch[1] ?? '0', 10);
  const month = Number.parseInt(dateMatch[2] ?? '0', 10) - 1;
  const day = Number.parseInt(dateMatch[3] ?? '0', 10);

  const localDate = new Date(
    year,
    month,
    day,
    timeParts.hour,
    timeParts.minute,
    timeParts.second,
    0,
  );

  if (Number.isNaN(localDate.getTime())) {
    return null;
  }

  return localDate.getTime();
}

function parseObjectives(value: unknown): unknown {
  if (typeof value === 'string') {
    const raw = value.trim();
    if (raw === '') {
      return null;
    }
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  // If already parsed (e.g. MongoDB returns JSON natively), return as-is
  if (value !== null && value !== undefined) {
    return value;
  }
  return null;
}

function normalizeDateInput(value: string | undefined): string {
  const parsed = parseDateParts(value);
  if (!parsed) {
    return toDateOnly(new Date());
  }

  const year = String(parsed.year).padStart(4, '0');
  const month = String(parsed.month).padStart(2, '0');
  const day = String(parsed.day).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Convert a YYYY-MM-DD string to a Date at start of that day (UTC). */
function dateStringToStartOfDay(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

/** Convert a YYYY-MM-DD string to a Date at end of that day (UTC). */
function dateStringToEndOfDay(dateStr: string): Date {
  return new Date(`${dateStr}T23:59:59.999Z`);
}

export interface AddReviewInput {
  courseId: string;
  rating: number;
  review: string;
}

export interface RegisterEventInput {
  eventId: string;
  name: string;
  phone: string;
  attendStatus: string;
}

export interface AddEventFeedbackInput {
  eventId: string;
  rating: number;
  review: string;
}

type EventRow = {
  id: number;
  title: string | null;
  description: string | null;
  event_date: Date | null;
  from_time: Date | null;
  to_time: Date | null;
  image: string | null;
  objectives: string | null;
  duration: string | null;
  is_recording_available: number | null;
  instructor_id: number | null;
  [key: string]: unknown;
};

// Legacy placeholder image, served by the PHP host (lms.teachersindia.in).
const DUMMY_IMAGE_URL = toLegacyFileUrl('uploads/dummy.jpg');

export class EngagementService {
  constructor(private readonly prisma: PrismaClient = getPrismaClient()) {}

  // 2026-10-03 — same dead-host defect as the assignment files: relative
  // legacy paths were prefixed with APP_BASE_URL (https://api.teachersindia.in,
  // no DNS record). toLegacyFileUrl resolves them on lms.teachersindia.in.
  private toFileUrl(path: unknown): string {
    const normalized = toNullableString(path);
    if (!normalized) {
      return '';
    }
    return toLegacyFileUrl(normalized);
  }

  private async getUserById(userId: string) {
    if (!userId) {
      return null;
    }

    return this.prisma.users.findFirst({
      where: {
        id: toIntId(userId),
        deleted_at: null,
      },
      select: {
        id: true,
        name: true,
        image: true,
        course_id: true,
      },
    });
  }

  private eventStatus(eventDate: unknown, fromTime: unknown, toTime: unknown): string {
    const now = Date.now();
    const startsAt = toDateTimeEpoch(eventDate, fromTime);
    const endsAt = toDateTimeEpoch(eventDate, toTime);

    if (startsAt !== null && now < startsAt) {
      return `Next Event ${formatLegacyDateDayMonth(eventDate)} ${formatLegacyTime(fromTime)}`;
    }

    if (endsAt !== null && now > endsAt) {
      return 'Expired';
    }

    return 'Live Now';
  }

  private filterEventsByWindow(events: EventRow[], filter?: string): EventRow[] {
    if (filter !== 'weekly' && filter !== 'monthly') {
      return events;
    }

    const now = new Date();
    let start = '';
    let end = '';

    if (filter === 'weekly') {
      const startDate = new Date(now);
      startDate.setDate(now.getDate() - now.getDay());
      startDate.setHours(0, 0, 0, 0);

      const endDate = new Date(startDate);
      endDate.setDate(startDate.getDate() + 6);
      endDate.setHours(23, 59, 59, 999);

      start = toDateOnly(startDate);
      end = toDateOnly(endDate);
    }

    if (filter === 'monthly') {
      const startDate = new Date(now.getFullYear(), now.getMonth(), 1);
      const endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0);

      start = toDateOnly(startDate);
      end = toDateOnly(endDate);
    }

    if (!start || !end) {
      return events;
    }

    return events.filter((eventRow) => {
      const date = toDateOnly(eventRow.event_date);
      return date >= start && date <= end;
    });
  }

  private async toEventPayload(userId: string, eventRow: EventRow): Promise<Record<string, unknown>> {
    const eventId = eventRow.id;
    const instructorId = eventRow.instructor_id;

    const instructor =
      instructorId
        ? await this.prisma.users.findFirst({
            where: {
              id: instructorId,
              deleted_at: null,
            },
            select: {
              id: true,
              name: true,
              image: true,
            },
          })
        : null;

    const recordings = await this.prisma.recorded_events.findMany({
      where: {
        event_id: eventId,
        deleted_at: null,
      },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        title: true,
        video_url: true,
        duration: true,
        summary: true,
      },
    });

    const isRegistered = await this.prisma.event_registration.count({
      where: {
        event_id: eventId,
        user_id: toIntId(userId),
        deleted_at: null,
      },
    });

    const fromTime = timeColumnToString(eventRow.from_time);
    const toTime = timeColumnToString(eventRow.to_time);

    return {
      id: eventId,
      title: toStringValue(eventRow.title),
      description: toStringValue(eventRow.description),
      date: formatLegacyDateDmy(eventRow.event_date),
      formatted_date: formatLegacyDateShortMonth(eventRow.event_date),
      time: `${formatLegacyTime(fromTime)} - ${formatLegacyTime(toTime)}`,
      image: this.toFileUrl(eventRow.image) || DUMMY_IMAGE_URL,
      objectives: parseObjectives(eventRow.objectives),
      duration: toStringValue(eventRow.duration),
      recording_status: eventRow.is_recording_available === 1 ? 'Available' : 'Not available',
      recordings,
      status: this.eventStatus(eventRow.event_date, fromTime, toTime),
      is_registered: isRegistered,
      instructor_name: toStringValue(instructor?.name),
      instructor_image: this.toFileUrl(instructor?.image) || DUMMY_IMAGE_URL,
    };
  }

  async listFeed(userId: string): Promise<{ feed: Record<string, unknown>[] }> {
    const user = await this.getUserById(userId);
    if (!user) {
      return {
        feed: [],
      };
    }

    const courseId = user.course_id;

    // Fetch feeds that match the user's course or apply to all courses (course_id = null)
    const feedRows = await this.prisma.feed.findMany({
      where: {
        deleted_at: null,
        OR: [
          ...(courseId ? [{ course_id: courseId }] : []),
          { course_id: null },
        ],
      },
      orderBy: { id: 'asc' },
    });

    // Collect instructor IDs to batch-fetch users
    const instructorIds = [...new Set(feedRows.map((f) => f.instructor_id).filter((v): v is number => v !== null))];
    const instructors = instructorIds.length > 0
      ? await this.prisma.users.findMany({
          where: {
            id: { in: instructorIds },
            deleted_at: null,
          },
          select: { id: true, name: true, image: true },
        })
      : [];
    const instructorMap = new Map(instructors.map((u) => [u.id, u]));

    // Collect feed IDs for batch count queries
    const feedIds = feedRows.map((f) => f.id);

    // Batch fetch: all likes for these feeds by this user
    const userLikes = await this.prisma.feed_likes.findMany({
      where: {
        feed_id: { in: feedIds },
        user_id: toIntId(userId),
        deleted_at: null,
      },
      select: { feed_id: true },
    });
    const userLikedFeedIds = new Set(userLikes.map((l) => l.feed_id));

    // Batch fetch: total like counts per feed
    const allLikes = await this.prisma.feed_likes.groupBy({
      by: ['feed_id'],
      where: {
        feed_id: { in: feedIds },
        deleted_at: null,
      },
      _count: { feed_id: true },
    });
    const likesCountMap = new Map(allLikes.map((l) => [l.feed_id, l._count.feed_id]));

    const output: Record<string, unknown>[] = [];

    for (const row of feedRows) {
      const instructor = row.instructor_id ? instructorMap.get(row.instructor_id) : null;

      // Ansaba UAT 2026-05-22 — numeric foreign keys must default to 0,
      // not empty string, so Flutter's int models don't blow up parsing.
      output.push({
        id: row.id,
        title: toStringValue(row.title),
        content: toStringValue(row.content),
        feed_category_id: row.feed_category_id ?? 0,
        course_id: row.course_id ?? 0,
        image: this.toFileUrl(row.image),
        date: formatLegacyDateDmy(row.created_at),
        instructor_id: row.instructor_id ?? 0,
        instructor_name: toStringValue(instructor?.name),
        instructor_image: this.toFileUrl(instructor?.image) || DUMMY_IMAGE_URL,
        is_liked: userLikedFeedIds.has(row.id) ? 1 : 0,
        likes: likesCountMap.get(row.id) ?? 0,
      });
    }

    return {
      feed: output,
    };
  }

  async markFeedWatched(userId: string, feedId: string): Promise<void> {
    if (!userId || !feedId) {
      return;
    }

    const watched = await this.prisma.feed_watched.count({
      where: {
        feed_id: toNullableIntId(feedId),
        user_id: toNullableIntId(userId),
        deleted_at: null,
      },
    });

    if (watched > 0) {
      return;
    }

    const now = new Date();

    await this.prisma.feed_watched.create({
      data: {
        feed_id: toNullableIntId(feedId),
        user_id: toNullableIntId(userId),
        created_by: toNullableIntId(userId),
        created_at: now,
      },
    });
  }

  async toggleFeedLike(userId: string, feedId: string): Promise<void> {
    if (!userId || !feedId) {
      return;
    }

    const existing = await this.prisma.feed_likes.findFirst({
      where: {
        feed_id: toNullableIntId(feedId),
        user_id: toNullableIntId(userId),
        deleted_at: null,
      },
      select: { id: true },
    });

    const now = new Date();

    if (existing) {
      await this.prisma.feed_likes.update({
        where: { id: existing.id },
        data: {
          deleted_at: now,
          deleted_by: toNullableIntId(userId),
        },
      });
      return;
    }

    await this.prisma.feed_likes.create({
      data: {
        feed_id: toNullableIntId(feedId),
        user_id: toNullableIntId(userId),
        created_by: toNullableIntId(userId),
        created_at: now,
      },
    });
  }

  async addFeedComment(userId: string, feedId: string, comment: string): Promise<void> {
    if (!userId || !feedId) {
      return;
    }

    const now = new Date();

    await this.prisma.feed_comments.create({
      data: {
        user_id: toNullableIntId(userId),
        feed_id: toNullableIntId(feedId),
        comment,
        created_by: toNullableIntId(userId),
        created_at: now,
      },
    });
  }

  async listFeedComments(feedId: string): Promise<Record<string, unknown>[]> {
    if (!feedId) {
      return [];
    }

    // Fetch comments
    const comments = await this.prisma.feed_comments.findMany({
      where: {
        feed_id: toNullableIntId(feedId),
        deleted_at: null,
      },
      orderBy: { id: 'asc' },
    });

    if (comments.length === 0) {
      return [];
    }

    // Fetch the feed for this feedId
    const feedRow = await this.prisma.feed.findFirst({
      where: {
        id: toIntId(feedId),
        deleted_at: null,
      },
      select: { title: true, content: true },
    });

    // Collect user IDs and batch-fetch
    const userIds = [...new Set(comments.map((c) => c.user_id).filter((v): v is number => v !== null))];
    const users = await this.prisma.users.findMany({
      where: {
        id: { in: userIds },
        deleted_at: null,
      },
      select: { id: true, name: true, image: true },
    });
    const userMap = new Map(users.map((u) => [u.id, u]));

    return comments.map((row) => {
      const user = row.user_id !== null ? userMap.get(row.user_id) : undefined;
      return {
        feed_id: row.feed_id,
        feed_title: toStringValue(feedRow?.title),
        content: toStringValue(feedRow?.content),
        comment_id: row.id,
        comment: toStringValue(row.comment),
        date: formatLegacyDateDmy(row.created_at),
        user_id: row.user_id,
        user_name: toStringValue(user?.name),
        profile: this.toFileUrl(user?.image),
      };
    });
  }

  async addOrUpdateReview(userId: string, input: AddReviewInput): Promise<void> {
    const now = new Date();

    const existing = await this.prisma.review.findFirst({
      where: {
        course_id: toNullableIntId(input.courseId),
        user_id: toNullableIntId(userId),
        deleted_at: null,
      },
      select: { id: true },
    });

    if (existing) {
      await this.prisma.review.update({
        where: { id: existing.id },
        data: {
          rating: input.rating,
          review: input.review,
          updated_by: toNullableIntId(userId),
          updated_at: now,
        },
      });
      return;
    }

    await this.prisma.review.create({
      data: {
        user_id: toNullableIntId(userId),
        course_id: toNullableIntId(input.courseId),
        rating: input.rating,
        review: input.review,
        created_by: toNullableIntId(userId),
        created_at: now,
      },
    });
  }

  async getUserReview(userId: string, courseId: string): Promise<Record<string, unknown> | null> {
    const row = await this.prisma.review.findFirst({
      where: {
        course_id: toNullableIntId(courseId),
        user_id: toNullableIntId(userId),
        deleted_at: null,
      },
      select: {
        id: true,
        course_id: true,
        user_id: true,
        rating: true,
        review: true,
      },
    });

    if (!row) {
      return null;
    }

    return {
      id: row.id,
      // Ansaba UAT 2026-05-22 — numeric ids default to 0, not '', so Flutter int models don't crash.
      course_id: row.course_id ?? 0,
      user_id: row.user_id ?? 0,
      rating: row.rating ?? 0,
      review: toStringValue(row.review),
    };
  }

  async toggleReviewLike(userId: string, reviewId: string): Promise<void> {
    if (!userId || !reviewId) {
      return;
    }

    const existing = await this.prisma.review_like.findFirst({
      where: {
        review_id: toIntId(reviewId),
        user_id: toIntId(userId),
        deleted_at: null,
      },
      select: { id: true },
    });

    const now = new Date();

    if (existing) {
      await this.prisma.review_like.update({
        where: { id: existing.id },
        data: {
          deleted_at: now,
          deleted_by: toIntId(userId),
        },
      });
      return;
    }

    await this.prisma.review_like.create({
      data: {
        review_id: toIntId(reviewId),
        user_id: toIntId(userId),
        created_by: toIntId(userId),
        updated_by: 0,
        deleted_by: 0,
        created_at: now,
      },
    });
  }

  // Naji UAT 2026-05-18 — Mobile app force-update + payment version check.
  // Legacy PHP endpoint /api/home/app_version returned a flat 4-field JSON:
  //   { ios_force_update, android_force_update, ios_payment_version, android_payment_version }
  // The app_version table stores android (`app_version`) + iOS
  // (`app_version_ios`); optional settings rows can override the
  // payment_version values independently if the mobile team needs them
  // decoupled. Public endpoint — version checks run BEFORE login.
  async getAppVersion(): Promise<Record<string, string>> {
    const [versionRow, settings] = await Promise.all([
      this.prisma.app_version.findFirst({
        where: { deleted_at: null },
        select: { app_version: true, app_version_ios: true },
        orderBy: { id: 'desc' },
      }),
      this.prisma.settings.findMany({
        where: {
          deleted_at: null,
          key: { in: ['ios_force_update', 'android_force_update', 'ios_payment_version', 'android_payment_version'] },
        },
        select: { key: true, value: true },
      }),
    ]);

    const android = versionRow?.app_version ?? '';
    const ios = versionRow?.app_version_ios ?? '';
    const settingsMap = new Map(settings.map((s) => [s.key, s.value ?? '']));

    return {
      ios_force_update: settingsMap.get('ios_force_update') || ios,
      android_force_update: settingsMap.get('android_force_update') || android,
      ios_payment_version: settingsMap.get('ios_payment_version') || ios,
      android_payment_version: settingsMap.get('android_payment_version') || android,
    };
  }

  async getNotifications(userId: string): Promise<Record<string, unknown>[]> {
    const user = await this.getUserById(userId);
    if (!user) {
      return [];
    }

    const rows = await this.prisma.notification.findMany({
      where: {
        deleted_at: null,
      },
      orderBy: { id: 'desc' },
      select: {
        id: true,
        title: true,
        description: true,
        created_at: true,
      },
    });

    // Per-user read state lives in notification_read (markNotificationAsRead
    // writes there); merge it so is_read is accurate — this also fixes the bell
    // dropdown and the Notifications page previously showing everything unread.
    const readRows = await this.prisma.notification_read.findMany({
      where: { user_id: toIntId(userId), deleted_at: null },
      select: { notification_id: true },
    });
    const readSet = new Set(readRows.map((r) => r.notification_id));

    return rows.map((row) => ({
      id: row.id,
      title: toStringValue(row.title),
      description: stripHtml(toStringValue(row.description)),
      created_at: row.created_at ? row.created_at.toISOString() : '',
      is_read: readSet.has(row.id) ? 1 : 0,
    }));
  }

  // The mobile app's Notifications page. TTII 2026-12-25 (Naji, WhatsApp
  // "Notifications page"): the time row under each message was empty because
  // `date` — the field the app prints next to its clock icon — was never sent,
  // and the list ran oldest-first. Newest first now, with a readable date and
  // the student's read state.
  async getNotificationList(userId?: string): Promise<Record<string, unknown>[]> {
    const rows = await this.prisma.notification.findMany({
      where: {
        deleted_at: null,
      },
      orderBy: { id: 'desc' },
      select: {
        id: true,
        title: true,
        description: true,
        created_at: true,
      },
    });

    const userIdInt = toNullableIntId(userId);
    const readSet = new Set<number>();
    if (userIdInt !== null && rows.length > 0) {
      const readRows = await this.prisma.notification_read.findMany({
        where: { user_id: userIdInt, deleted_at: null },
        select: { notification_id: true },
      });
      for (const r of readRows) readSet.add(r.notification_id);
    }

    return rows.map((row) => ({
      id: row.id,
      title: toStringValue(row.title),
      description: stripHtml(decodeHtmlEntities(toStringValue(row.description))),
      date: formatNotificationDate(row.created_at),
      created_at: row.created_at ? row.created_at.toISOString() : '',
      is_read: readSet.has(row.id) ? 1 : 0,
    }));
  }

  async markNotificationAsRead(userId: string, notificationId: string): Promise<boolean> {
    if (!userId || !notificationId) {
      return false;
    }

    const existing = await this.prisma.notification_read.count({
      where: {
        user_id: toIntId(userId),
        notification_id: toIntId(notificationId),
        deleted_at: null,
      },
    });

    if (existing > 0) {
      return true;
    }

    const now = new Date();

    await this.prisma.notification_read.create({
      data: {
        notification_id: toIntId(notificationId),
        user_id: toIntId(userId),
        status: 1,
        created_by: toIntId(userId),
        created_at: now,
      },
    });

    return true;
  }

  async saveNotificationToken(userId: string, token: string): Promise<boolean> {
    if (token.trim() === '' || !userId) {
      return false;
    }

    const now = new Date();

    const result = await this.prisma.users.updateMany({
      where: {
        id: toIntId(userId),
        deleted_at: null,
      },
      data: {
        notification_token: token,
        updated_at: now,
        updated_by: toNullableIntId(userId),
      },
    });

    return result.count > 0;
  }

  async listEvents(userId: string, filter?: string): Promise<{ expired: unknown[]; live: unknown[]; upcoming: unknown[] }> {
    const rows = await this.prisma.events.findMany({
      where: {
        deleted_at: null,
      },
      orderBy: { id: 'asc' },
    });

    const filtered = this.filterEventsByWindow(rows as unknown as EventRow[], filter);

    const expired: unknown[] = [];
    const live: unknown[] = [];
    const upcoming: unknown[] = [];

    for (const eventRow of filtered) {
      const payload = await this.toEventPayload(userId, eventRow);
      const status = toStringValue(payload.status);

      if (status.includes('Live Now')) {
        live.push(payload);
      } else if (status.includes('Next Live')) {
        upcoming.push(payload);
      } else {
        expired.push(payload);
      }
    }

    return {
      expired,
      live,
      upcoming,
    };
  }

  async getEventDetails(userId: string, eventId: string): Promise<Record<string, unknown> | null> {
    if (!eventId) {
      return null;
    }

    const event = await this.prisma.events.findFirst({
      where: {
        id: toIntId(eventId),
        deleted_at: null,
      },
    });

    if (!event) {
      return null;
    }

    return this.toEventPayload(userId, event as unknown as EventRow);
  }

  async registerEvent(
    userId: string,
    input: RegisterEventInput,
  ): Promise<{ success: boolean; duplicate: boolean }> {
    if (!userId || !input.eventId) {
      return {
        success: false,
        duplicate: false,
      };
    }

    const existing = await this.prisma.event_registration.count({
      where: {
        event_id: toNullableIntId(input.eventId),
        user_id: toIntId(userId),
        deleted_at: null,
      },
    });

    if (existing > 0) {
      return {
        success: false,
        duplicate: true,
      };
    }

    const now = new Date();

    await this.prisma.event_registration.create({
      data: {
        user_id: toIntId(userId),
        name: input.name,
        phone: input.phone,
        event_id: toNullableIntId(input.eventId),
        attend_status: toNullableIntId(input.attendStatus),
        created_by: toNullableIntId(userId),
        created_at: now,
      },
    });

    return {
      success: true,
      duplicate: false,
    };
  }

  async addEventFeedback(userId: string, input: AddEventFeedbackInput): Promise<boolean> {
    if (!userId || !input.eventId) {
      return false;
    }

    const existing = await this.prisma.review.count({
      where: {
        user_id: toNullableIntId(userId),
        event_id: toNullableIntId(input.eventId),
        deleted_at: null,
      },
    });

    if (existing > 0) {
      return false;
    }

    const now = new Date();

    await this.prisma.review.create({
      data: {
        rating: input.rating,
        user_id: toNullableIntId(userId),
        event_id: toNullableIntId(input.eventId),
        review: input.review,
        item_type: 2,
        created_by: toNullableIntId(userId),
        created_at: now,
      },
    });

    return true;
  }

  async getMyTask(userId: string, dateInput: string | undefined): Promise<Record<string, unknown>> {
    const date = normalizeDateInput(dateInput);
    const dateStart = dateStringToStartOfDay(date);
    const dateEnd = dateStringToEndOfDay(date);

    // Find the user's cohort via cohort_students + cohorts. The
    // cohort_students.cohort_id column carries the stringified cohorts.id
    // (numeric) for new rows, or the legacy cohorts.cohort_id text code
    // for old rows — match both so My Task picks the right cohort.
    const cohortStudent = await this.prisma.cohort_students.findFirst({
      where: {
        user_id: toNullableIntId(userId),
        deleted_at: null,
      },
      select: {
        cohort_id: true,
      },
    });

    let cohort: {
      id: number;
      title: string | null;
      cohort_id: string | null;
      course_id: number | null;
      instructor_id: number | null;
      start_date: Date | null;
      end_date: Date | null;
    } | null = null;

    if (cohortStudent && cohortStudent.cohort_id) {
      const ref = String(cohortStudent.cohort_id).trim();
      const refNum = Number(ref);
      const cohortWhere = Number.isFinite(refNum) && refNum > 0 && /^\d+$/.test(ref)
        ? { id: refNum, deleted_at: null }
        : { cohort_id: ref, deleted_at: null };
      cohort = await this.prisma.cohorts.findFirst({
        where: cohortWhere,
        select: {
          id: true,
          title: true,
          cohort_id: true,
          course_id: true,
          instructor_id: true,
          start_date: true,
          end_date: true,
        },
      });
    }

    const scheduledLiveClasses: Record<string, unknown>[] = [];
    const overdueLiveClasses: Record<string, unknown>[] = [];
    const scheduledAssignments: Record<string, unknown>[] = [];
    const overdueAssignments: Record<string, unknown>[] = [];

    if (cohort) {
      const cohortId = cohort.id;

      // Live classes + assignments both depend only on cohortId and are
      // independent — fetch them in one concurrent wave, not serially.
      // Perf 2026-07-04.
      const [liveClasses, assignments] = await Promise.all([
        this.prisma.live_class.findMany({
          where: {
            cohort_id: toNullableIntId(cohortId),
            date: {
              gte: dateStart,
              lte: dateEnd,
            },
            deleted_at: null,
          },
          orderBy: { id: 'asc' },
          select: {
            id: true,
            session_id: true,
            title: true,
            fromTime: true,
            toTime: true,
            date: true,
            repeat_dates: true,
            zoom_id: true,
            password: true,
            video_url: true,
          },
        }),
        this.prisma.assignment.findMany({
          where: {
            cohort_id: toNullableIntId(cohortId),
            due_date: {
              gte: dateStart,
              lte: dateEnd,
            },
            deleted_at: null,
          },
          orderBy: { id: 'asc' },
          select: {
            id: true,
            title: true,
            description: true,
            added_date: true,
            due_date: true,
            from_time: true,
            to_time: true,
            instructions: true,
          },
        }),
      ]);

      for (const liveClass of liveClasses) {
        const payload = {
          id: liveClass.id,
          session_id: toStringValue(liveClass.session_id),
          title: toStringValue(liveClass.title),
          fromTime: toStringValue(liveClass.fromTime),
          toTime: toStringValue(liveClass.toTime),
          date: toDateOnly(liveClass.date),
          repeat_dates: toStringValue(liveClass.repeat_dates),
          zoom_id: toStringValue(liveClass.zoom_id),
          password: toStringValue(liveClass.password),
          video_url: toStringValue(liveClass.video_url),
          instructor_id: cohort.instructor_id ?? 0,
          fromDate: toDateOnly(liveClass.date),
          toDate: toDateOnly(liveClass.date),
          course_id: cohort.course_id ?? 0,
          type: 'Live',
        };

        if (toDateOnly(liveClass.date) === date) {
          scheduledLiveClasses.push(payload);
        } else if (toDateOnly(liveClass.date) < date) {
          overdueLiveClasses.push(payload);
        }
      }

      for (const assignment of assignments) {
        const payload = {
          id: assignment.id,
          title: toStringValue(assignment.title),
          description: toStringValue(assignment.description),
          added_date: toDateOnly(assignment.added_date),
          due_date: toDateOnly(assignment.due_date),
          from_time: toStringValue(assignment.from_time),
          to_time: toStringValue(assignment.to_time),
          instructions: toStringValue(assignment.instructions),
          type: 'Assignment',
        };

        if (toDateOnly(assignment.due_date) === date) {
          scheduledAssignments.push(payload);
        } else if (toDateOnly(assignment.due_date) < date) {
          overdueAssignments.push(payload);
        }
      }
    }

    return {
      cohort: cohort
        ? {
            cohort_id: cohort.id,
            cohort_title: toStringValue(cohort.title),
            cohort_code: toStringValue(cohort.cohort_id),
            course_id: cohort.course_id ?? 0,
            cohort_instructor: cohort.instructor_id ?? 0,
            cohort_start_date: toDateOnly(cohort.start_date),
            cohort_end_date: toDateOnly(cohort.end_date),
          }
        : [],
      scheduled: {
        live_classes: scheduledLiveClasses,
        assignments: scheduledAssignments,
      },
      overdue: {
        live_classes: overdueLiveClasses,
        assignments: overdueAssignments,
      },
    };
  }

  // Naji 2026-05-04: student detail view needs a Live Classes tab.
  // Returns every live_class scheduled for any cohort the student is
  // enrolled in, optionally filtered to a specific course. Each row is
  // tagged with `status` (upcoming / today / past) so the UI can group
  // them without re-doing the date math client-side.
  async listStudentLiveClasses(
    userId: string,
    options?: { courseId?: string },
  ): Promise<Record<string, unknown>[]> {
    const userIdInt = toNullableIntId(userId);
    if (userIdInt === null) return [];

    const cohortStudents = await this.prisma.cohort_students.findMany({
      where: { user_id: userIdInt, deleted_at: null },
      select: { cohort_id: true },
    });

    const rawRefs = cohortStudents
      .map((cs) => (cs.cohort_id == null ? '' : String(cs.cohort_id).trim()))
      .filter((s) => s.length > 0);
    const numericRefs: number[] = [];
    const textRefs: string[] = [];
    for (const ref of rawRefs) {
      const n = Number(ref);
      if (Number.isFinite(n) && n > 0 && /^\d+$/.test(ref)) numericRefs.push(n);
      else textRefs.push(ref);
    }

    const cohortWhereOr: Prisma.cohortsWhereInput[] = [];
    if (numericRefs.length > 0) cohortWhereOr.push({ id: { in: numericRefs } });
    if (textRefs.length > 0) cohortWhereOr.push({ cohort_id: { in: textRefs } });
    if (cohortWhereOr.length === 0) return [];

    const courseIdInt = options?.courseId ? toNullableIntId(options.courseId) : null;

    // Naji 2026-08-19 — a cohort can serve several programs (PG + Diploma).
    // Filtering on the scalar course_id alone made the second program's students
    // see an empty Live Classes tab for a class they are actually in, while the
    // standalone Live Classes page (which passes no course) still showed it —
    // two screens contradicting each other.
    const pivotCohortIds = await cohortIdsForCourse(this.prisma, courseIdInt);
    const courseMatch: Prisma.cohortsWhereInput[] = [];
    if (courseIdInt !== null) {
      courseMatch.push({ course_id: courseIdInt });
      if (pivotCohortIds.length > 0) courseMatch.push({ id: { in: pivotCohortIds } });
    }

    const cohorts = await this.prisma.cohorts.findMany({
      where: {
        AND: [
          { OR: cohortWhereOr },
          ...(courseMatch.length > 0 ? [{ OR: courseMatch }] : []),
        ],
        deleted_at: null,
      },
      select: {
        id: true,
        title: true,
        cohort_id: true,
        course_id: true,
        subject_id: true,
        instructor_id: true,
      },
    });
    if (cohorts.length === 0) return [];

    const cohortIds = cohorts.map((c) => c.id);
    const cohortById = new Map(cohorts.map((c) => [c.id, c]));

    const liveClasses = await this.prisma.live_class.findMany({
      where: { cohort_id: { in: cohortIds }, deleted_at: null },
      orderBy: [{ date: 'asc' }, { fromTime: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        cohort_id: true,
        title: true,
        session_id: true,
        zoom_id: true,
        password: true,
        join_url: true,
        platform: true,
        date: true,
        fromTime: true,
        toTime: true,
        recording_url: true,
        recording_storage_key: true,
        video_url: true,
      },
    });

    const subjectIds = [...new Set(cohorts.map((c) => c.subject_id).filter((v): v is number => v !== null))];
    const subjects = subjectIds.length > 0
      ? await this.prisma.subject.findMany({ where: { id: { in: subjectIds } }, select: { id: true, title: true } })
      : [];
    const subjectMap = new Map(subjects.map((s) => [s.id, s.title]));

    const instructorIds = [...new Set(cohorts.map((c) => c.instructor_id).filter((v): v is number => v !== null))];
    const instructors = instructorIds.length > 0
      ? await this.prisma.users.findMany({ where: { id: { in: instructorIds } }, select: { id: true, name: true } })
      : [];
    const instructorMap = new Map(instructors.map((u) => [u.id, u.name]));

    const todayMs = new Date().setHours(0, 0, 0, 0);
    const nowMs = Date.now();
    return liveClasses.map((lc) => {
      const cohort = lc.cohort_id !== null ? cohortById.get(lc.cohort_id) ?? null : null;
      const dateMs = lc.date ? new Date(lc.date).setHours(0, 0, 0, 0) : null;
      let status: 'upcoming' | 'today' | 'past' = 'upcoming';
      if (dateMs === null) status = 'upcoming';
      else if (dateMs < todayMs) status = 'past';
      else if (dateMs === todayMs) status = 'today';
      const hasRecording = Boolean(lc.recording_url || lc.recording_storage_key || lc.video_url);
      // Naji UAT 2026-08-08 — students only get the Teams join URL from T-10
      // until the class ends (+ grace). Opening the link early STARTS the
      // meeting and auto-records a throwaway artifact over the real session
      // (5 Aug 2026 incident). Graph has no time-based lobby, so the URL is
      // withheld here as well as hidden in the UI; every student surface,
      // web AND the Flutter /live_class/index, reads this one mapper.
      // Instructors are NOT gated — they come through instructor-service.
      const joinOpen = isLiveClassJoinOpen(
        liveClassJoinWindowFromColumns(lc.date, lc.fromTime, lc.toTime),
        nowMs,
      );
      return {
        id: lc.id,
        title: toStringValue(lc.title),
        date: toDateOnly(lc.date),
        // Naji 2026-05-04: from_time / to_time were going out as
        // "1970-01-01T19:30:00.000Z" because Prisma reads MySQL TIME as
        // a Date anchored at the unix epoch and toStringValue called
        // toISOString. Use timeColumnToString to get "HH:MM:SS".
        from_time: timeColumnToString(lc.fromTime),
        to_time: timeColumnToString(lc.toTime),
        platform: toStringValue(lc.platform),
        join_url: joinOpen ? toStringValue(lc.join_url) : '',
        zoom_id: toStringValue(lc.zoom_id),
        password: toStringValue(lc.password),
        // Null-safe every field: Flutter models type these as non-nullable
        // String/int, so a null (e.g. a class with no instructor or subject)
        // crashes with "Null is not a subtype of String" / renders "null".
        cohort_id: cohort?.id ?? 0,
        cohort_title: cohort?.title ?? '',
        cohort_code: cohort?.cohort_id ?? '',
        course_id: cohort?.course_id ?? 0,
        subject_id: cohort?.subject_id ?? 0,
        subject_title: cohort?.subject_id ? subjectMap.get(cohort.subject_id) ?? '' : '',
        instructor_name: cohort?.instructor_id ? instructorMap.get(cohort.instructor_id) ?? '' : '',
        has_recording: hasRecording,
        recording_url: toStringValue(lc.recording_url || lc.video_url),
        // Flutter app expects video_files to ALWAYS be a list — a null crashes
        // its List parse ("Null is not a subtype of List"). We model recordings
        // via recording_url/has_recording, so this legacy field is an empty
        // array (Ansaba 2026-06-30: /live_class/index must return [] not null).
        video_files: [] as unknown[],
        status,
      };
    });
  }

  // Real "recent activity" for the learner — the student's own actions with
  // timestamps, unified across assignment submissions/grading, payments, exam
  // attempts, live-class attendance and lesson progress, newest first. (Naji
  // 2026-06-05: Recent Activity must be the learner's activities, not the
  // notification feed.) Each source is capped, then merged and sorted; nothing
  // is fabricated — an action only appears if its row exists with a timestamp.
  async listStudentRecentActivity(
    userId: string,
    limit = 8,
  ): Promise<Array<{ id: string; type: string; title: string; detail: string; created_at: string }>> {
    const uid = toNullableIntId(userId);
    if (uid === null) return [];

    const [submissions, payments, examAttempts, attendance, videoProgress] = await Promise.all([
      this.prisma.assignment_submissions.findMany({
        where: { user_id: uid, deleted_at: null },
        orderBy: { created_at: 'desc' },
        take: limit,
        select: { id: true, assignment_id: true, marks: true, created_at: true, verified_at: true },
      }),
      // Legacy student_payments rows store '0000-00-00' in paid_date, which
      // Prisma's MySQL driver refuses to hydrate — that crashed the WHOLE
      // student dashboard. Read via $queryRaw with NULLIF so the bad literal
      // becomes NULL instead of throwing (same fix used across operations).
      this.prisma.$queryRaw<
        Array<{ id: number; amount: number | null; installment_details: string | null; paid_date: Date | null }>
      >`
        SELECT id, amount, installment_details, NULLIF(paid_date, '0000-00-00') AS paid_date
        FROM student_payments
        WHERE user_id = ${uid} AND deleted_at IS NULL AND paid_date IS NOT NULL AND paid_date <> '0000-00-00'
        ORDER BY paid_date DESC
        LIMIT ${limit}`,
      this.prisma.exam_attempt.findMany({
        where: { user_id: uid, deleted_at: null, submit_status: true },
        orderBy: { end_time: 'desc' },
        take: limit,
        select: { id: true, exam_id: true, score: true, end_time: true, created_at: true },
      }),
      this.prisma.live_class_attendance.findMany({
        where: { user_id: uid, first_joined_at: { not: null } },
        orderBy: { first_joined_at: 'desc' },
        take: limit,
        select: { id: true, live_class_id: true, first_joined_at: true },
      }),
      this.prisma.video_progress_status.findMany({
        where: { user_id: uid, deleted_at: null },
        orderBy: { updated_at: 'desc' },
        take: limit,
        select: { id: true, lesson_file_id: true, updated_at: true, created_at: true },
      }),
    ]);

    const assignmentIds = [...new Set(submissions.map((s) => s.assignment_id).filter((v): v is number => v != null))];
    const examIds = [...new Set(examAttempts.map((e) => e.exam_id).filter((v): v is number => v != null))];
    const liveIds = [...new Set(attendance.map((a) => a.live_class_id).filter((v): v is number => v != null))];
    const lessonFileIds = [...new Set(videoProgress.map((v) => v.lesson_file_id).filter((v): v is number => v != null))];

    const [assignments, exams, liveClasses, lessonFiles] = await Promise.all([
      this.prisma.assignment.findMany({ where: { id: { in: assignmentIds } }, select: { id: true, title: true, cohort_id: true } }),
      this.prisma.exam.findMany({
        where: { id: { in: examIds } },
        select: { id: true, title: true, publish_result: true, result_published_at: true, parent_exam_id: true, is_practice: true },
      }),
      this.prisma.live_class.findMany({ where: { id: { in: liveIds } }, select: { id: true, title: true } }),
      this.prisma.lesson_files.findMany({ where: { id: { in: lessonFileIds } }, select: { id: true, title: true } }),
    ]);
    const aTitle = new Map(assignments.map((a) => [a.id, a.title]));
    const eTitle = new Map(exams.map((e) => [e.id, e.title]));
    // Naji UAT 2026-08-13 — an exam result is published by EITHER of two live
    // admin actions, and they write DIFFERENT columns: Evaluation → "Publish
    // results" stamps result_published_at (operations-service
    // publishExamResults), while the Exams table's per-row "Publish Result"
    // flips publish_result (publishExamResult). Neither back-fills the other,
    // so a score counts as published when either says so — gating on one column
    // alone would hide results a student is legitimately entitled to see.
    //
    // A student only ever SITS a child sitting, but the Exams table lists (and
    // publishes) the PARENT — so a child must also count as published when its
    // parent is. publishExamResult now cascades, and this fallback additionally
    // covers any exam published before that cascade existed, so no back-fill
    // UPDATE is needed on production.
    const isRowPublished = (e: { publish_result: boolean | null; result_published_at: Date | null }): boolean =>
      e.publish_result === true || e.result_published_at != null;
    const parentIds = [...new Set(exams.map((e) => e.parent_exam_id).filter((v): v is number => v != null))];
    const parents = parentIds.length
      ? await this.prisma.exam.findMany({
          where: { id: { in: parentIds } },
          select: { id: true, publish_result: true, result_published_at: true },
        })
      : [];
    const publishedParentIds = new Set(parents.filter(isRowPublished).map((p) => p.id));
    const publishedExamIds = new Set(
      exams
        .filter((e) => isRowPublished(e) || (e.parent_exam_id != null && publishedParentIds.has(e.parent_exam_id)))
        .map((e) => e.id),
    );
    // A practice paper is self-assessment — the institute never publishes it, so
    // gating it would promise a result that can never arrive. Its score is the
    // student's own feedback and always shown.
    const practiceExamIds = new Set(exams.filter((e) => Number(e.is_practice) === 1).map((e) => e.id));
    const lTitle = new Map(liveClasses.map((l) => [l.id, l.title]));
    const lfTitle = new Map(lessonFiles.map((f) => [f.id, f.title]));

    // Resolve each assignment's subject (Naji 2026-06-05: Recent Activity should
    // read the subject name, not a generic "assignment"): assignment -> cohort
    // -> subject.
    const cohortIds = [...new Set(assignments.map((a) => a.cohort_id).filter((v): v is number => v != null))];
    const cohorts = cohortIds.length
      ? await this.prisma.cohorts.findMany({ where: { id: { in: cohortIds } }, select: { id: true, subject_id: true } })
      : [];
    const cohortSubject = new Map(cohorts.map((c) => [c.id, c.subject_id]));
    const subjectIds = [...new Set(cohorts.map((c) => c.subject_id).filter((v): v is number => v != null))];
    const subjects = subjectIds.length
      ? await this.prisma.subject.findMany({ where: { id: { in: subjectIds } }, select: { id: true, title: true } })
      : [];
    const subjectTitle = new Map(subjects.map((s) => [s.id, s.title]));
    const aSubject = new Map(
      assignments.map((a) => {
        const subId = a.cohort_id != null ? cohortSubject.get(a.cohort_id) ?? null : null;
        return [a.id, subId != null ? subjectTitle.get(subId) ?? '' : ''];
      }),
    );

    const iso = (d: Date | null): string => (d ? d.toISOString() : '');
    const items: Array<{ id: string; type: string; title: string; detail: string; created_at: string }> = [];

    for (const s of submissions) {
      const subj = s.assignment_id != null ? aSubject.get(s.assignment_id) : '';
      const title = subj || aTitle.get(s.assignment_id ?? -1) || 'an assignment';
      if (s.created_at) {
        items.push({ id: `sub-${s.id}`, type: 'assignment', title: `Submitted ${title}`, detail: '', created_at: iso(s.created_at) });
      }
      if (s.verified_at) {
        items.push({ id: `grade-${s.id}`, type: 'grade', title: `${title} was graded`, detail: s.marks ? `Marks: ${s.marks}` : '', created_at: iso(s.verified_at) });
      }
    }
    for (const p of payments) {
      items.push({ id: `pay-${p.id}`, type: 'payment', title: `Payment of ₹${p.amount ?? 0} received`, detail: p.installment_details || '', created_at: iso(p.paid_date) });
    }
    for (const e of examAttempts) {
      const title = eTitle.get(e.exam_id ?? -1) || 'an exam';
      // Until the institute publishes, the learner sees that the paper was
      // received and NOTHING about how it went — no score, no percentage, no
      // pass/fail. `detail` stays a string (never null) for the Flutter parse.
      const isPractice = e.exam_id != null && practiceExamIds.has(e.exam_id);
      const isResultPublished = isPractice || (e.exam_id != null && publishedExamIds.has(e.exam_id));
      const detail = isResultPublished && e.score != null ? `Score: ${e.score}` : 'Result awaited';
      items.push({ id: `exam-${e.id}`, type: 'exam', title: `Attempted ${title}`, detail, created_at: iso(e.end_time ?? e.created_at) });
    }
    for (const a of attendance) {
      const title = lTitle.get(a.live_class_id) || 'a live class';
      items.push({ id: `live-${a.id}`, type: 'live', title: `Attended ${title}`, detail: '', created_at: iso(a.first_joined_at) });
    }
    for (const v of videoProgress) {
      const title = lfTitle.get(v.lesson_file_id ?? -1) || 'a lesson';
      items.push({ id: `vid-${v.id}`, type: 'lesson', title: `Watched ${title}`, detail: '', created_at: iso(v.updated_at ?? v.created_at) });
    }

    return items
      .filter((i) => i.created_at)
      .sort((x, y) => (x.created_at < y.created_at ? 1 : x.created_at > y.created_at ? -1 : 0))
      .slice(0, limit);
  }

  // Resolve the recording target for a live class IF the calling student
  // is enrolled in that cohort. Returns the same shape the admin route
  // returns: { kind: 'key', key } for storage-backed recordings,
  // { kind: 'url', url } for external links, or null when nothing's
  // available.
  async getStudentLiveRecordingTarget(
    userId: string,
    liveClassId: string,
  ): Promise<{ kind: 'key'; key: string } | { kind: 'url'; url: string } | null> {
    const userIdInt = toNullableIntId(userId);
    const liveIdInt = toNullableIntId(liveClassId);
    if (userIdInt === null || liveIdInt === null) return null;

    const live = await this.prisma.live_class.findFirst({
      where: { id: liveIdInt, deleted_at: null },
      select: {
        cohort_id: true,
        recording_storage_key: true,
        recording_url: true,
        video_url: true,
      },
    });
    if (!live || live.cohort_id === null) return null;

    // Verify enrolment — either numeric id match OR legacy text-code match
    // (mirrors the dual-format lookup used elsewhere).
    const cohortIdNumStr = String(live.cohort_id);
    const cohortRow = await this.prisma.cohorts.findFirst({
      where: { id: live.cohort_id, deleted_at: null },
      select: { id: true, cohort_id: true },
    });
    const cohortRefs = [cohortIdNumStr];
    if (cohortRow?.cohort_id) cohortRefs.push(cohortRow.cohort_id);
    const enrolment = await this.prisma.cohort_students.findFirst({
      where: { user_id: userIdInt, cohort_id: { in: cohortRefs }, deleted_at: null },
      select: { id: true },
    });
    if (!enrolment) return null;

    if (live.recording_storage_key) return { kind: 'key', key: live.recording_storage_key };
    const fallback = live.recording_url || live.video_url;
    if (fallback && /^https?:\/\//i.test(fallback)) return { kind: 'url', url: fallback };
    return null;
  }

  async getSupportMessages(userId: string): Promise<Record<string, unknown>[]> {
    if (!userId) {
      return [];
    }

    const rows = await this.prisma.support_chat.findMany({
      where: {
        chat_id: toNullableIntId(userId),
        deleted_at: null,
      },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        chat_id: true,
        sender_id: true,
        message: true,
        created_at: true,
        updated_at: true,
      },
    });

    return rows.map((row) => ({
      id: row.id,
      chat_id: row.chat_id,
      sender_id: row.sender_id,
      message: toStringValue(row.message),
      created_at: toStringValue(row.created_at),
      updated_at: toStringValue(row.updated_at),
    }));
  }

  async submitSupportMessage(userId: string, message: string): Promise<boolean> {
    if (!userId || message.trim() === '') {
      return false;
    }

    const now = new Date();

    await this.prisma.support_chat.create({
      data: {
        chat_id: toNullableIntId(userId),
        sender_id: toNullableIntId(userId),
        message,
        created_at: now,
        created_by: toNullableIntId(userId),
        updated_at: now,
        updated_by: toNullableIntId(userId),
      },
    });

    return true;
  }

  // Ansaba UAT 2026-05-27 — the Flutter mobile-app home tab was stuck on a
  // buffering spinner because /home/index returned 404 on the new API.
  // Side-by-side curl against the legacy PHP showed the expected shape
  // (data.userdata + banner[] + ongoing_course[] + today_tasks[] +
  // courses[] + upcoming_schedules.{live_class,events,exams} +
  // learning_progress.{individual_courses,total_assignments,badge_earned,
  // practice,payment,exam}). This builder returns the exact shape; the
  // sections we don't compute yet ship as empty arrays / zero scalars so
  // Flutter parses cleanly. Real numbers can land in follow-up commits
  // without changing the keys.
  async getHomeIndex(userId: string, sessionToken: string): Promise<Record<string, unknown>> {
    const { buildLegacyUserData } = await import('../auth/legacy-user-data.js');
    const userIdInt = toNullableIntId(userId);

    const [userRow, banners] = await Promise.all([
      userIdInt
        ? this.prisma.users.findFirst({
            where: { id: userIdInt, deleted_at: null },
            select: {
              id: true, student_id: true, name: true, role_id: true,
              course_id: true, email: true, user_email: true, phone: true,
              device_id: true, status: true, academic_year: true, image: true,
              profile_picture: true, dob: true,
            },
          })
        : Promise.resolve(null),
      this.prisma.banners.findMany({
        where: { deleted_at: null },
        orderBy: { id: 'asc' },
        take: 10,
      }),
    ]);

    const userdata = buildLegacyUserData(userRow as Record<string, unknown> | null, sessionToken);

    // Enrolments — ongoing (NULL/Active/On Hold…) vs completed/graduated,
    // the same split the My Course page uses.
    const enrolments = userIdInt
      ? await this.prisma.enrol.findMany({
          where: { user_id: userIdInt, deleted_at: null },
          select: { course_id: true, enrollment_status: true },
        })
      : [];
    const ongoingCourseIds = new Set<number>();
    const completedCourseIds = new Set<number>();
    for (const e of enrolments) {
      if (e.course_id == null) continue;
      const s = String(e.enrollment_status ?? '').trim().toLowerCase();
      if (s === 'completed' || s === 'graduated') completedCourseIds.add(e.course_id);
      else ongoingCourseIds.add(e.course_id);
    }

    // TTII 2026-12-25 (Naji, WhatsApp feedback on the app dashboard): the
    // ongoing cards only saw courses among the newest 20, counted lessons by
    // lesson.course_id alone ("6 Subjects | 0 Lessons", "27 Subjects" for the
    // PG Diploma) and used a different progress formula from My Course (4% here,
    // 21% there for the same course). Counts and progress now come from the
    // same ContentService helpers the My Course cards use.
    const contentService = await this.contentServiceForHome();

    const enrolledIds = [...new Set([...ongoingCourseIds, ...completedCourseIds])];
    const courseSelect = { id: true, title: true, thumbnail: true, total_amount: true, sale_price: true, status: true } as const;
    const [enrolledCourseRows, featuredCourseRows] = await Promise.all([
      enrolledIds.length > 0
        ? this.prisma.course.findMany({
            where: { id: { in: enrolledIds }, deleted_at: null },
            select: courseSelect,
            orderBy: { id: 'desc' },
          })
        : Promise.resolve([]),
      // "Recommended courses": published courses the student is not enrolled in.
      this.prisma.course.findMany({
        where: {
          deleted_at: null,
          status: 'published',
          ...(enrolledIds.length > 0 ? { id: { notIn: enrolledIds } } : {}),
        },
        select: courseSelect,
        orderBy: { id: 'desc' },
        take: 12,
      }),
    ]);

    const cardCounts = await contentService.getCourseCardCounts([
      ...enrolledCourseRows.map((c) => c.id),
      ...featuredCourseRows.map((c) => c.id),
    ]);
    const progressByCourse = new Map<number, number>();
    await Promise.all(
      enrolledCourseRows.map(async (c) => {
        try {
          progressByCourse.set(c.id, await contentService.getCourseProgressPercent(userId, String(c.id)));
        } catch {
          progressByCourse.set(c.id, 0);
        }
      }),
    );

    // Resolve banner URL via the same legacy-asset helper used everywhere
    // else so /uploads/banners/... paths come out fully qualified.
    const bannerOut = banners.map((b) => ({
      id: String(b.id),
      title: String(b.title ?? ''),
      image: toLegacyFileUrl(b.image),
      url: String(b.url ?? ''),
      type: String(b.type ?? ''),
      is_course_banner: String(b.is_course_banner ?? 0),
      course_id: String(b.course_id ?? 0),
      is_enrolled: b.course_id != null && ongoingCourseIds.has(b.course_id) ? 1 : 0,
    }));

    // Ansaba UAT 2026-05-27 — Flutter Home + My Course cards type
    // `subjects`, `lessons`, and `progress` as int (never null).
    const courseToTiny = (
      c: (typeof enrolledCourseRows)[number],
      kind: 'ongoing' | 'featured',
    ): Record<string, unknown> => {
      const counts = cardCounts.get(c.id) ?? { subjects: 0, lessons: 0, structureType: 1 as const };
      return {
        id: String(c.id),
        title: String(c.title ?? ''),
        thumbnail: toLegacyFileUrl(c.thumbnail),
        price: String(c.total_amount ?? '0'),
        discounted_price: String(c.sale_price ?? c.total_amount ?? '0'),
        // Every released app (≤ 1.1.0) prints the Recommended card's `lessons`
        // with the label "Subjects", so that card gets the subject count here
        // ("27 Subjects" for the 11-subject PG Diploma was Naji's complaint).
        // Ongoing cards print `subjects` and `lessons` under their own labels.
        lessons: kind === 'featured' ? counts.subjects : counts.lessons,
        subjects: counts.subjects,
        // Unambiguous copies for newer app builds.
        lesson_count: counts.lessons,
        subject_count: counts.subjects,
        structure_type: counts.structureType,
        progress: kind === 'ongoing' ? progressByCourse.get(c.id) ?? 0 : 0,
      };
    };

    const ongoingCourses = enrolledCourseRows
      .filter((c) => ongoingCourseIds.has(c.id))
      .map((c) => courseToTiny(c, 'ongoing'));
    const featuredCourses = featuredCourseRows.map((c) => courseToTiny(c, 'featured'));

    // Upcoming schedules — placeholders today so the shape parses
    // cleanly; live_class + exam buckets will fill in once we wire the
    // student-facing schedule view. PHP returns empty arrays for users
    // with no upcoming items anyway, so the parser is happy.
    const upcomingSchedules = {
      live_class: [] as Record<string, unknown>[],
      events: [] as Record<string, unknown>[],
      exams: [] as Record<string, unknown>[],
    };

    const learningProgress = await this.buildLearningProgress(
      userId,
      enrolledCourseRows.map((c) => c.id),
      progressByCourse,
      contentService,
    );

    return {
      status: 1,
      message: 'successfully',
      data: {
        userdata,
        banner: bannerOut,
        ongoing_course: ongoingCourses,
        today_tasks: [] as Record<string, unknown>[],
        courses: featuredCourses,
        upcoming_schedules: upcomingSchedules,
        learning_progress: learningProgress,
      },
    };
  }

  private contentServiceRef: ContentServiceType | null = null;
  private assessmentServiceRef: AssessmentServiceType | null = null;

  private async contentServiceForHome(): Promise<ContentServiceType> {
    if (!this.contentServiceRef) {
      const { ContentService } = await import('../content/content-service.js');
      this.contentServiceRef = new ContentService(this.prisma);
    }
    return this.contentServiceRef;
  }

  private async assessmentServiceForHome(): Promise<AssessmentServiceType> {
    if (!this.assessmentServiceRef) {
      const { AssessmentService } = await import('../assessment/assessment-service.js');
      this.assessmentServiceRef = new AssessmentService({ prisma: this.prisma });
    }
    return this.assessmentServiceRef;
  }

  // The dashboard's "Learning Progress" cards. TTII 2026-12-25 (Naji: every
  // card read 0 / 0%, for a live student too) — they were hard-coded zeros.
  // Same keys and value types the legacy PHP sent (the app int.parse()s every
  // `progress`, so each one is a whole number):
  //   individual_courses — courses enrolled; progress = their average progress
  //   total_assignments  — assignments set for the student's cohorts; progress = % submitted
  //   badge_earned       — "certificates issued / courses enrolled"
  //   practice           — lesson quizzes in those courses; progress = % taken
  //   exam               — "exams sat / exams allotted"
  //   payment            — no longer shown by the app (kept for older builds)
  // Each number is worked out on its own; one failing never blanks the rest.
  private async buildLearningProgress(
    userId: string,
    enrolledCourseIds: number[],
    progressByCourse: Map<number, number>,
    contentService: ContentServiceType,
  ): Promise<Record<string, { score: string | number; progress: string | number }>> {
    const userIdInt = toNullableIntId(userId);
    const pct = (part: number, whole: number): number =>
      whole > 0 ? Math.max(0, Math.min(100, Math.round((part / whole) * 100))) : 0;

    const courseCount = enrolledCourseIds.length;
    const averageProgress = courseCount > 0
      ? Math.round(enrolledCourseIds.reduce((sum, id) => sum + (progressByCourse.get(id) ?? 0), 0) / courseCount)
      : 0;

    const [assignments, exams, practice, certificates] = await Promise.allSettled([
      (async () => {
        const service = await this.assessmentServiceForHome();
        const data = await service.listAssignments(userId, {});
        const all = ['current', 'upcoming', 'completed'].flatMap((key) => {
          const list = data[key];
          return Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
        });
        const submitted = all.filter((a) => Number(a.is_submitted ?? 0) > 0).length;
        return { total: all.length, submitted };
      })(),
      (async () => {
        const service = await this.assessmentServiceForHome();
        const data = await service.listExams(userId, {});
        const all = ['upcoming_exams', 'expired_exams'].flatMap((key) => {
          const list = data[key];
          return Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
        });
        const seen = new Set<string>();
        const unique = all.filter((e) => {
          const id = typeof e.id === 'number' || typeof e.id === 'string' ? String(e.id) : '';
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        const allotted = unique.filter((e) => Number(e.is_allocated ?? 0) === 1).length;
        const sat = unique.filter((e) => Number(e.is_submitted ?? e.is_attempted ?? 0) === 1).length;
        // A paper already sat counts as allotted even if the allocation changed since.
        return { total: Math.max(allotted, sat), sat };
      })(),
      (async () => {
        const quizFileIds = await contentService.getQuizLessonFileIdsForCourses(enrolledCourseIds);
        if (quizFileIds.length === 0 || userIdInt === null) return { total: quizFileIds.length, taken: 0 };
        const taken = await this.prisma.practice_attempt.findMany({
          where: {
            user_id: userIdInt,
            submit_status: true,
            deleted_at: null,
            lesson_file_id: { in: quizFileIds.map((id) => String(id)) },
          },
          select: { lesson_file_id: true },
          distinct: ['lesson_file_id'],
        });
        return { total: quizFileIds.length, taken: taken.length };
      })(),
      (async () => {
        if (userIdInt === null || courseCount === 0) return 0;
        const docs = await this.prisma.credential_documents.findMany({
          where: { user_id: userIdInt, status: 'valid', course_id: { in: enrolledCourseIds } },
          select: { course_id: true },
          distinct: ['course_id'],
        });
        return docs.length;
      })(),
    ]);

    const assignmentStats = assignments.status === 'fulfilled' ? assignments.value : { total: 0, submitted: 0 };
    const examStats = exams.status === 'fulfilled' ? exams.value : { total: 0, sat: 0 };
    const practiceStats = practice.status === 'fulfilled' ? practice.value : { total: 0, taken: 0 };
    const certificatesEarned = certificates.status === 'fulfilled' ? Math.min(certificates.value, courseCount) : 0;

    return {
      individual_courses: { score: String(courseCount), progress: String(averageProgress) },
      total_assignments: {
        score: String(assignmentStats.total),
        progress: pct(assignmentStats.submitted, assignmentStats.total),
      },
      badge_earned: {
        score: `${certificatesEarned}/${courseCount}`,
        progress: String(pct(certificatesEarned, courseCount)),
      },
      practice: { score: String(practiceStats.total), progress: pct(practiceStats.taken, practiceStats.total) },
      payment: { score: 0, progress: '0' },
      exam: { score: `${examStats.sat}/${examStats.total}`, progress: String(pct(examStats.sat, examStats.total)) },
    };
  }
}
