import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { AuthService } from '../auth/auth-service.js';
import { extractAuthToken, requireLegacyAuth } from '../auth/middleware.js';
import {
  EngagementService,
  type AddEventFeedbackInput,
  type AddReviewInput,
  type RegisterEventInput,
} from '../engagement/engagement-service.js';

interface RegisterEngagementRoutesOptions {
  authService?: AuthService;
  engagementService?: EngagementService;
  [key: string]: unknown;
}

function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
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
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim();
}

// The legacy /live_class/index response groups the student's live classes into
// expired / live / upcoming buckets. The Flutter app reads data.expired/.live/
// .upcoming as a MAP, so the payload MUST be an object — a flat array crashes it
// with "type 'String' is not a subtype of type 'int' of 'index'".
type LiveClassRow = Record<string, unknown>;

function liveClassMinutes(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function liveClassBucket(row: LiveClassRow): 'expired' | 'live' | 'upcoming' {
  if (row.status === 'past') return 'expired';
  if (row.status === 'upcoming') return 'upcoming';
  // status === 'today': split by time of day so an in-progress class is "live".
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const toMinutes = liveClassMinutes(row.to_time);
  const fromMinutes = liveClassMinutes(row.from_time);
  if (toMinutes !== null && nowMinutes > toMinutes) return 'expired';
  if (fromMinutes !== null && nowMinutes < fromMinutes) return 'upcoming';
  return 'live';
}

function groupLiveClassesByState(rows: LiveClassRow[]): {
  expired: LiveClassRow[];
  live: LiveClassRow[];
  upcoming: LiveClassRow[];
} {
  const groups = {
    expired: [] as LiveClassRow[],
    live: [] as LiveClassRow[],
    upcoming: [] as LiveClassRow[],
  };
  for (const row of rows) {
    const bucket = liveClassBucket(row);
    if (bucket === 'expired') {
      // Naji 2026-06-24: the Flutter app opens the recording player when an
      // ended class reports status === 'Expired' (capital E). Relabel ended
      // classes so ONLY those WITH a recording report 'Expired'; ones without
      // (has_recording false / empty recording_url, e.g. id 219) report
      // 'Ended' so the app never opens an empty player. Web /student/live_classes
      // is unaffected — it returns the flat array, not these buckets.
      groups.expired.push({ ...row, status: row.has_recording === true ? 'Expired' : 'Ended' });
    } else {
      groups[bucket].push(row);
    }
  }
  return groups;
}

function requestPayload(request: FastifyRequest): Record<string, unknown> {
  if (request.method === 'GET') {
    return (request.query as Record<string, unknown>) ?? {};
  }

  if (request.body && typeof request.body === 'object') {
    return request.body as Record<string, unknown>;
  }

  return {};
}

function requestUserId(request: FastifyRequest): string {
  const id = request.authContext?.user.id;
  return id !== undefined && id !== null ? String(id) : '';
}

function sendEngagementError(reply: FastifyReply, error: unknown): void {
  const message = error instanceof Error ? error.message : 'Internal engagement error.';

  reply.code(500).send({
    status: 0,
    message,
    data: {},
  });
}

export function registerEngagementRoutes(
  app: FastifyInstance,
  options: RegisterEngagementRoutesOptions = {},
): void {
  const authService = options.authService ?? new AuthService();
  const engagementService = options.engagementService ?? new EngagementService();
  const requireAuth = requireLegacyAuth(authService);

  app.get('/feed/index', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const data = await engagementService.listFeed(requestUserId(request));
      reply.code(200).send({
        status: 1,
        message: 'success',
        data,
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/feed/feed_watched', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      await engagementService.markFeedWatched(requestUserId(request), toStringValue(payload.feed_id));
      reply.code(200).send({
        status: 1,
        message: 'success',
        data: [],
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/feed/feed_like', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      await engagementService.toggleFeedLike(requestUserId(request), toStringValue(payload.feed_id));
      reply.code(200).send({
        status: 1,
        message: 'success',
        data: [],
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/feed/add_feed_comment', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      await engagementService.addFeedComment(
        requestUserId(request),
        toStringValue(payload.feed_id),
        toStringValue(payload.comment),
      );
      reply.code(200).send({
        status: 1,
        message: 'success',
        data: [],
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/feed/feed_comments', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      const comments = await engagementService.listFeedComments(toStringValue(payload.feed_id));
      reply.code(200).send({
        status: 1,
        message: 'success',
        data: comments,
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/review/add_review', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      const input: AddReviewInput = {
        courseId: toStringValue(payload.course_id),
        rating: toNumber(payload.rating),
        review: toStringValue(payload.review),
      };

      await engagementService.addOrUpdateReview(requestUserId(request), input);

      reply.code(200).send({
        status: 1,
        message: 'success',
        data: [],
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/review/get_user_review', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      const review = await engagementService.getUserReview(requestUserId(request), toStringValue(payload.course_id));

      reply.code(200).send({
        status: 1,
        message: 'success',
        data: review,
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/review/like_review', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      await engagementService.toggleReviewLike(requestUserId(request), toStringValue(payload.review_id));

      reply.code(200).send({
        status: 1,
        message: 'success',
        data: [],
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  // Naji UAT 2026-05-18 — Mobile app version check. Public, matches the
  // legacy PHP shape so the existing mobile app can repoint at the new LMS
  // without changing the version-check call.
  app.get('/home/app_version', async (_request, reply) => {
    try {
      const data = await engagementService.getAppVersion();
      reply.code(200).send(data);
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  // Ansaba UAT 2026-05-27 — /home/index drives the mobile-app landing
  // tab. Was missing on the new API → Flutter sat on a buffering spinner.
  // Returns the same shape the legacy PHP returned so the existing app
  // parses cleanly: data.userdata + banner + ongoing_course + today_tasks
  // + courses + upcoming_schedules + learning_progress.
  app.get('/home/index', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const userId = requestUserId(request);
      const token = extractAuthToken(request) ?? '';
      const data = await engagementService.getHomeIndex(userId, token);
      reply.code(200).send(data);
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/home/get_notification', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const notifications = await engagementService.getNotifications(requestUserId(request));
      reply.code(200).send({
        status: 1,
        message: 'Success',
        data: notifications,
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/home/get_notification_list', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const notifications = await engagementService.getNotificationList(requestUserId(request));
      // Ansaba UAT 2026-05-22 — Flutter expects `status: 1/0`, not boolean.
      reply.code(200).send({
        status: 1,
        message: 'Success',
        data: notifications,
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/home/mark_notification_as_read', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      const marked = await engagementService.markNotificationAsRead(
        requestUserId(request),
        toStringValue(payload.notification_id),
      );

      reply.code(200).send({
        status: marked ? 1 : 0,
        message: marked ? 'Success' : 'Something went wrong',
        data: [],
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/home/save_notification_token', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      const token = toStringValue(payload.notification_token);
      const saved = await engagementService.saveNotificationToken(requestUserId(request), token);

      reply.code(200).send({
        status: saved ? 1 : 0,
        message: saved ? 'Token saved successfully' : 'Token is empty',
        data: [],
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/events/index', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      const data = await engagementService.listEvents(requestUserId(request), toStringValue(payload.filter));
      reply.code(200).send({
        status: 1,
        message: 'succesfully',
        data,
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/events/get_event_details', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      const eventDetails = await engagementService.getEventDetails(requestUserId(request), toStringValue(payload.event_id));

      if (!eventDetails) {
        reply.code(200).send({
          status: 'error',
          message: 'Event not found',
        });
        return;
      }

      reply.code(200).send({
        status: 'success',
        data: eventDetails,
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.post('/events/register_event', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      const input: RegisterEventInput = {
        eventId: toStringValue(payload.event_id),
        name: toStringValue(payload.name),
        phone: toStringValue(payload.phone),
        attendStatus: toStringValue(payload.attend_status),
      };

      const result = await engagementService.registerEvent(requestUserId(request), input);

      if (result.duplicate) {
        // Ansaba UAT 2026-05-22 — Flutter expects `status: 1/0`, not boolean.
        reply.code(200).send({
          status: 0,
          message: 'You are already registered..!',
          data: [],
        });
        return;
      }

      reply.code(200).send({
        status: result.success ? 1 : 0,
        message: result.success ? 'success' : 'Something Went Wrong',
        data: [],
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/events/add_feedback', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      const input: AddEventFeedbackInput = {
        eventId: toStringValue(payload.event_id),
        rating: toNumber(payload.rating),
        review: toStringValue(payload.review),
      };

      const created = await engagementService.addEventFeedback(requestUserId(request), input);

      reply.code(200).send({
        status: created ? 1 : 0,
        message: created ? 'succesfully' : 'Already Exist',
        data: [],
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/my_task/index', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      const data = await engagementService.getMyTask(requestUserId(request), toStringValue(payload.date));

      reply.code(200).send({
        status: 1,
        message: 'success',
        data,
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  // Live classes for the current student, optionally scoped to a course.
  // Used by the "Live Classes" tab in the student course detail view.
  app.get('/student/live_classes', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      const courseId = toStringValue(payload.course_id);
      const data = await engagementService.listStudentLiveClasses(
        requestUserId(request),
        courseId ? { courseId } : {},
      );
      reply.code(200).send({ status: 1, message: 'success', data });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  // Recent activity for the student dashboard — the learner's own actions
  // (submissions, payments, exam attempts, attendance, lessons), newest first.
  app.get('/student/recent_activity', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const data = await engagementService.listStudentRecentActivity(requestUserId(request));
      reply.code(200).send({ status: 1, message: 'success', data });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  // Legacy PHP path the mobile (Flutter) app calls: /live_class/index?subject_id=.
  // Returns the student's live classes filtered to a subject, same shape as
  // /student/live_classes (which already powers the web Live Classes view).
  app.get('/live_class/index', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      // The Flutter app sends the subject via the misspelled `subect_id`;
      // accept both spellings so subject filtering keeps working.
      const subjectId = toStringValue(payload.subject_id) || toStringValue(payload.subect_id);
      const courseId = toStringValue(payload.course_id);
      const all = await engagementService.listStudentLiveClasses(
        requestUserId(request),
        courseId ? { courseId } : {},
      );
      // subject_id on the row is numeric; toStringValue() returns '' for
      // numbers, so use String() to compare against the (string) query param.
      const filtered = subjectId
        ? all.filter((row) => String(row.subject_id) === subjectId)
        : all;
      // PHP-faithful shape: data is an OBJECT of expired/live/upcoming arrays,
      // not a flat array (which crashes the Flutter list parse).
      const grouped = groupLiveClassesByState(filtered);
      // Vidit 2026-07-07 — the mobile Expired player reads data.expired[].
      // video_files[].link, but the mapper leaves video_files [] for every row.
      // Fill it for recorded/expired classes using the same access-checked
      // resolver as the recording-url route (legacy URL as-is; private DO Spaces
      // recordings signed here). Left [] when there is genuinely no recording.
      const storage = options.storage as
        | { createSignedDownloadUrl: (input: { key: string; expiresInSeconds: number }) => Promise<string> }
        | undefined;
      await Promise.all(
        grouped.expired.map(async (row) => {
          const existing = row.video_files;
          if (Array.isArray(existing) && existing.length > 0) return;
          if (!row.has_recording) return;
          try {
            const target = await engagementService.getStudentLiveRecordingTarget(
              requestUserId(request),
              String(row.id),
            );
            if (!target) return;
            let link = '';
            if (target.kind === 'url') link = target.url;
            else if (storage) link = await storage.createSignedDownloadUrl({ key: target.key, expiresInSeconds: 3600 });
            if (link) row.video_files = [{ link, rendition: 'auto' }];
          } catch {
            // Leave video_files [] if resolution/signing fails — never null.
          }
        }),
      );
      reply.code(200).send({ status: 1, message: 'success', data: grouped });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  // Returns a playable URL for a live-class recording the student can
  // access — either a freshly-signed DO Spaces URL (when the recording
  // was synced from Microsoft Graph) or the legacy external link.
  app.get('/student/live_classes/recording-url', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      const liveClassId = toStringValue(payload.id);
      const target = await engagementService.getStudentLiveRecordingTarget(requestUserId(request), liveClassId);
      if (!target) {
        reply.code(404).send({ status: 0, message: 'Recording not available yet for this session.' });
        return;
      }
      if (target.kind === 'url') {
        reply.code(200).send({ status: 1, data: { url: target.url, expiresInSeconds: 0 } });
        return;
      }
      const storage = options.storage as { createSignedDownloadUrl: (input: { key: string; expiresInSeconds: number }) => Promise<string> } | undefined;
      if (!storage) {
        reply.code(503).send({ status: 0, message: 'Storage provider not configured.' });
        return;
      }
      const expiresInSeconds = 3600;
      const url = await storage.createSignedDownloadUrl({ key: target.key, expiresInSeconds });
      reply.code(200).send({ status: 1, data: { url, expiresInSeconds } });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.get('/support/get_messages', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const messages = await engagementService.getSupportMessages(requestUserId(request));

      reply.code(200).send({
        status: 1,
        message: 'success',
        data: messages,
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });

  app.post('/support/submit_message', { preHandler: [requireAuth] }, async (request, reply) => {
    try {
      const payload = requestPayload(request);
      const submitted = await engagementService.submitSupportMessage(
        requestUserId(request),
        toStringValue(payload.message),
      );

      reply.code(200).send({
        status: submitted ? 1 : 0,
        message: submitted ? 'message send successfully' : 'something went wrong!',
      });
    } catch (error: unknown) {
      sendEngagementError(reply, error);
    }
  });
}
