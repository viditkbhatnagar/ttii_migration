// Signed links for the lesson quiz page the mobile app opens in a web view.
//
// TTII 2026-12-25 (Naji, WhatsApp feedback "Lesson + Assessment + Video"): the
// app's assessments opened a blank page. quiz_link pointed at the legacy PHP
// practice page (lms.teachersindia.in/exam/practice_web_view_new/<userId>/...),
// which identified the student by a bare user id in the URL and graded with the
// old PHP grader. The app now gets a link to our own quiz page instead
// (routes/app-quiz.ts), backed by the same native quiz service the web portal
// uses. A web view cannot send the app's auth token, so the link carries a
// short-lived HMAC token that names the student AND the one lesson file it is
// for; it is useless for any other quiz and expires on its own.

import { createHmac, timingSafeEqual } from 'node:crypto';

import { env } from '../env.js';

// Long enough for a student who opens a lesson and takes the quiz later in the
// day; the app fetches a fresh link every time the lesson list loads.
export const APP_QUIZ_LINK_TTL_SECONDS = 12 * 60 * 60;

function signingKey(): Buffer {
  // Domain-separated from the storage signatures that share the base secret.
  return createHmac('sha256', env.STORAGE_LOCAL_SIGNING_KEY).update('ttii:app-quiz-link:v1').digest();
}

function signature(payload: string): string {
  return createHmac('sha256', signingKey()).update(payload).digest('base64url');
}

export function signAppQuizToken(userId: number, lessonFileId: number, nowMs: number = Date.now()): string {
  const expires = Math.floor(nowMs / 1000) + APP_QUIZ_LINK_TTL_SECONDS;
  const payload = `${userId}.${lessonFileId}.${expires}`;
  return `${payload}.${signature(payload)}`;
}

export type AppQuizTokenCheck =
  | { ok: true; userId: number }
  | { ok: false; reason: 'invalid' | 'expired' };

export function verifyAppQuizToken(
  token: string,
  lessonFileId: number,
  nowMs: number = Date.now(),
): AppQuizTokenCheck {
  const parts = token.trim().split('.');
  if (parts.length !== 4) return { ok: false, reason: 'invalid' };
  const [userPart, filePart, expPart, sigPart] = parts as [string, string, string, string];
  if (!/^\d+$/.test(userPart) || !/^\d+$/.test(filePart) || !/^\d+$/.test(expPart)) {
    return { ok: false, reason: 'invalid' };
  }
  const expected = Buffer.from(signature(`${userPart}.${filePart}.${expPart}`));
  const given = Buffer.from(sigPart);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { ok: false, reason: 'invalid' };
  }
  if (Number(filePart) !== lessonFileId) return { ok: false, reason: 'invalid' };
  if (Number(expPart) < Math.floor(nowMs / 1000)) return { ok: false, reason: 'expired' };
  const userId = Number(userPart);
  return userId > 0 ? { ok: true, userId } : { ok: false, reason: 'invalid' };
}

export function publicApiOrigin(): string {
  return (env.PUBLIC_API_URL ?? env.AINVOX_PUBLIC_BASE_URL).replace(/\/+$/, '');
}

export function appQuizUrl(userId: number, lessonFileId: number, nowMs: number = Date.now()): string {
  const token = signAppQuizToken(userId, lessonFileId, nowMs);
  return `${publicApiOrigin()}/api/app/quiz/${lessonFileId}?t=${encodeURIComponent(token)}`;
}
