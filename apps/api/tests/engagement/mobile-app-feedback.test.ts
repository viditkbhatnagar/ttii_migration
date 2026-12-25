// TTII 2026-12-25 — Naji's WhatsApp feedback on the mobile app: assessments
// (signed quiz page), notification dates and the LearnMate AI chat endpoints.
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import type { AssessmentService } from '../../src/assessment/assessment-service.js';
import type { AuthService } from '../../src/auth/auth-service.js';
import {
  APP_QUIZ_LINK_TTL_SECONDS,
  appQuizUrl,
  signAppQuizToken,
  verifyAppQuizToken,
} from '../../src/content/app-quiz-link.js';
import { formatNotificationDate } from '../../src/engagement/engagement-service.js';
import {
  LEARNMATE_NOT_READY_REPLY,
  registerAiFeatureRoutes,
  resetLearnMateHistories,
} from '../../src/routes/ai-features.js';
import { registerAppQuizRoutes } from '../../src/routes/app-quiz.js';

const NOW = Date.UTC(2026, 11, 25, 6, 0, 0);

describe('app quiz link tokens', () => {
  it('accepts its own token for the same lesson file', () => {
    const token = signAppQuizToken(42, 81, NOW);
    expect(verifyAppQuizToken(token, 81, NOW)).toEqual({ ok: true, userId: 42 });
  });

  it('rejects the token for any other lesson file', () => {
    const token = signAppQuizToken(42, 81, NOW);
    expect(verifyAppQuizToken(token, 82, NOW)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('rejects a tampered student id or signature', () => {
    const token = signAppQuizToken(42, 81, NOW);
    const [, file, exp, sig] = token.split('.');
    expect(verifyAppQuizToken(`43.${file}.${exp}.${sig}`, 81, NOW).ok).toBe(false);
    expect(verifyAppQuizToken(`42.${file}.${exp}.${sig}x`, 81, NOW).ok).toBe(false);
    expect(verifyAppQuizToken('garbage', 81, NOW).ok).toBe(false);
  });

  it('expires after the TTL', () => {
    const token = signAppQuizToken(42, 81, NOW);
    const later = NOW + (APP_QUIZ_LINK_TTL_SECONDS + 1) * 1000;
    expect(verifyAppQuizToken(token, 81, later)).toEqual({ ok: false, reason: 'expired' });
  });

  it('builds an absolute link to the quiz page', () => {
    const url = new URL(appQuizUrl(42, 81, NOW));
    expect(url.protocol).toBe('https:');
    expect(url.pathname).toBe('/api/app/quiz/81');
    expect(verifyAppQuizToken(url.searchParams.get('t') ?? '', 81, NOW)).toEqual({ ok: true, userId: 42 });
  });
});

describe('notification dates', () => {
  it('shows new-LMS rows (UTC instants) in India time', () => {
    expect(formatNotificationDate(new Date(Date.UTC(2026, 11, 24, 4, 45)))).toBe('24 Dec 2026, 10:15 AM');
  });

  it('shows legacy PHP rows (IST wall clock) as stored', () => {
    expect(formatNotificationDate(new Date(Date.UTC(2025, 4, 7, 15, 58, 50)))).toBe('7 May 2025, 3:58 PM');
  });

  it('is empty without a date', () => {
    expect(formatNotificationDate(null)).toBe('');
  });
});

describe('app quiz routes', () => {
  let app: FastifyInstance | null = null;
  afterEach(async () => {
    await app?.close();
    app = null;
  });

  function build(calls: Array<{ fn: string; args: unknown[] }>): FastifyInstance {
    const fake = {
      getStudentQuizForLessonFile: (...args: unknown[]) => {
        calls.push({ fn: 'data', args });
        return Promise.resolve({ status: 1, data: { lesson_file_id: 81, title: 'Assessment - Lesson 1', questions: [] } });
      },
      startStudentQuizAttempt: (...args: unknown[]) => {
        calls.push({ fn: 'start', args });
        return Promise.resolve({ status: 1, data: { attempt_id: 7 } });
      },
      submitStudentQuizAttempt: (...args: unknown[]) => {
        calls.push({ fn: 'submit', args });
        return Promise.resolve({ status: 1, data: { attempt_id: 7, percentage: 100 } });
      },
    } as unknown as AssessmentService;
    const instance = Fastify();
    instance.register(registerAppQuizRoutes, { prefix: '/api', assessmentService: fake });
    return instance;
  }

  it('serves the quiz page without caching', async () => {
    app = build([]);
    const res = await app.inject({ method: 'GET', url: '/api/app/quiz/81?t=x' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toContain("api('/data')");
    expect(res.body).toContain('<title>Assessment</title>');
    // The page script lives in a TS template literal; a lost backslash breaks it.
    const script = res.body.split('<script>')[1]?.split('</script>')[0] ?? '';
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    expect(() => new Function(script)).not.toThrow();
    expect(script).toContain("'\\n\\u2022 '");
  });

  it('refuses data without a valid token', async () => {
    const calls: Array<{ fn: string; args: unknown[] }> = [];
    app = build(calls);
    const missing = await app.inject({ method: 'GET', url: '/api/app/quiz/81/data' });
    expect(missing.statusCode).toBe(401);
    const otherFile = await app.inject({
      method: 'GET',
      url: `/api/app/quiz/82/data?t=${encodeURIComponent(signAppQuizToken(42, 81))}`,
    });
    expect(otherFile.statusCode).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it('loads, starts and submits for the student named in the token', async () => {
    const calls: Array<{ fn: string; args: unknown[] }> = [];
    app = build(calls);
    const t = encodeURIComponent(signAppQuizToken(42, 81));
    const data = await app.inject({ method: 'GET', url: `/api/app/quiz/81/data?t=${t}` });
    expect(data.statusCode).toBe(200);
    expect(data.json()).toMatchObject({ status: 1, data: { title: 'Assessment - Lesson 1' } });

    await app.inject({ method: 'POST', url: `/api/app/quiz/81/start?t=${t}`, payload: {} });
    const submit = await app.inject({
      method: 'POST',
      url: `/api/app/quiz/81/submit?t=${t}`,
      payload: {
        attempt_id: 7,
        answers: [
          { question_id: 19, selected: 2 },
          { question_id: 22, selected: [0, 3] },
          { question_id: 23, selected: null },
          { question_id: 'x', selected: 1 },
        ],
      },
    });
    expect(submit.json()).toMatchObject({ status: 1 });

    expect(calls.map((c) => c.fn)).toEqual(['data', 'start', 'submit']);
    expect(calls[0]?.args).toEqual(['42', '81']);
    expect(calls[2]?.args).toEqual([
      '42',
      {
        lessonFileId: '81',
        attemptId: '7',
        answers: [
          { question_id: 19, selected: 2 },
          { question_id: 22, selected: [0, 3] },
          { question_id: 23, selected: null },
        ],
      },
    ]);
  });
});

describe('LearnMate AI chat routes', () => {
  let app: FastifyInstance | null = null;
  afterEach(async () => {
    await app?.close();
    app = null;
    resetLearnMateHistories();
  });

  const fakeAuth = {
    authenticateAuthToken: (token: string) =>
      Promise.resolve(token === 'good-token' ? { user: { id: 42 } } : null),
    logAuthDenied: () => Promise.resolve(),
  } as unknown as AuthService;

  function build(): FastifyInstance {
    const instance = Fastify();
    instance.register(multipart);
    instance.register(registerAiFeatureRoutes, { prefix: '/api', authService: fakeAuth });
    return instance;
  }

  it('starts with an empty history', async () => {
    app = build();
    const res = await app.inject({ method: 'GET', url: '/api/ai_features/ai_chat_messages?auth_token=good-token' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 1, message: 'success', data: [] });
  });

  it('answers a multipart message (as the app sends it) and keeps the history', async () => {
    app = build();
    const boundary = '----ttii-test';
    const body =
      `--${boundary}\r\nContent-Disposition: form-data; name="message"\r\n\r\nWhat is Montessori?\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="auth_token"\r\n\r\ngood-token\r\n` +
      `--${boundary}--\r\n`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/ai_features/ai_send_message',
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: body,
    });
    expect(res.statusCode).toBe(200);
    const payload = res.json<{ status: number; data: { chat_history: Array<{ role: string; content: string }> } }>();
    expect(payload.status).toBe(1);
    expect(payload.data.chat_history.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(payload.data.chat_history[0]?.content).toBe('What is Montessori?');
    // OPENAI_PROVIDER is 'mock' outside production config: a clear note, not an echo.
    expect(payload.data.chat_history[1]?.content).toBe(LEARNMATE_NOT_READY_REPLY);

    const history = await app.inject({ method: 'GET', url: '/api/ai_features/ai_chat_messages?auth_token=good-token' });
    expect(history.json<{ data: unknown[] }>().data).toHaveLength(2);
  });

  it('always returns a chat_history list, even when not signed in', async () => {
    app = build();
    const res = await app.inject({
      method: 'POST',
      url: '/api/ai_features/ai_send_message',
      payload: { message: 'hi', auth_token: 'bad-token' },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ status: 0, data: { chat_history: [] } });
  });
});
