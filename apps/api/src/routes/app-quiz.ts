// Lesson quiz page for the mobile app's web view. The app opens the signed
// quiz_link from /lesson_file/* (content/app-quiz-link.ts); everything here is
// authorised by that link's token instead of the app's auth token, which a web
// view cannot send. Questions, attempts and grading are the native quiz service
// the web portal uses (AssessmentService.*StudentQuiz*), so a result taken in
// the app shows up in the portal and vice versa.

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { AssessmentService } from '../assessment/assessment-service.js';
import { verifyAppQuizToken } from '../content/app-quiz-link.js';
import { renderAppQuizPage } from './app-quiz-page.js';

export interface RegisterAppQuizRoutesOptions {
  assessmentService?: AssessmentService;
}

type QuizRequest = FastifyRequest<{ Params: { lessonFileId: string }; Querystring: { t?: string } }>;

function lessonFileIdOf(request: QuizRequest): number | null {
  const raw = String(request.params.lessonFileId ?? '');
  if (!/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return id > 0 ? id : null;
}

// Resolves the student from the link token, or answers 401 and returns null.
function authorise(request: QuizRequest, reply: FastifyReply): { userId: number; lessonFileId: number } | null {
  const lessonFileId = lessonFileIdOf(request);
  const token = typeof request.query.t === 'string' ? request.query.t : '';
  const check = lessonFileId && token ? verifyAppQuizToken(token, lessonFileId) : { ok: false as const, reason: 'invalid' as const };
  if (!lessonFileId || !check.ok) {
    reply
      .code(401)
      .header('Cache-Control', 'no-store')
      .send({
        status: 0,
        reason: check.ok ? 'invalid' : check.reason,
        message: !check.ok && check.reason === 'expired'
          ? 'This link has expired. Go back and open the assessment again.'
          : 'This link is not valid. Go back and open the assessment again.',
      });
    return null;
  }
  return { userId: check.userId, lessonFileId };
}

function parseAnswers(raw: unknown): Array<{ question_id: number; selected: number | number[] | null }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ question_id: number; selected: number | number[] | null }> = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue;
    const row = entry as Record<string, unknown>;
    const questionId = Number(row.question_id);
    if (!Number.isInteger(questionId) || questionId <= 0) continue;
    let selected: number | number[] | null = null;
    if (Array.isArray(row.selected)) {
      const list = row.selected.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n >= 0);
      selected = list.length > 0 ? list : null;
    } else if (row.selected !== null && row.selected !== undefined && row.selected !== '') {
      const n = Number(row.selected);
      selected = Number.isInteger(n) && n >= 0 ? n : null;
    }
    out.push({ question_id: questionId, selected });
  }
  return out;
}

export function registerAppQuizRoutes(app: FastifyInstance, options: RegisterAppQuizRoutesOptions = {}): void {
  let assessmentService = options.assessmentService ?? null;
  const service = (): AssessmentService => {
    assessmentService ??= new AssessmentService();
    return assessmentService;
  };
  const page = renderAppQuizPage();

  app.get('/app/quiz/:lessonFileId', async (request: QuizRequest, reply) => {
    // The page itself carries no data; it validates its token through /data.
    reply
      .code(200)
      .header('Cache-Control', 'no-store')
      .header('Referrer-Policy', 'no-referrer')
      .type('text/html; charset=utf-8')
      .send(page);
  });

  app.get('/app/quiz/:lessonFileId/data', async (request: QuizRequest, reply) => {
    const auth = authorise(request, reply);
    if (!auth) return;
    try {
      const result = await service().getStudentQuizForLessonFile(String(auth.userId), String(auth.lessonFileId));
      reply.code(200).header('Cache-Control', 'no-store').send(result);
    } catch (error: unknown) {
      request.log.error({ err: error }, 'app_quiz.data_failed');
      reply.code(500).send({ status: 0, message: 'Could not load this assessment. Please try again.' });
    }
  });

  app.post('/app/quiz/:lessonFileId/start', async (request: QuizRequest, reply) => {
    const auth = authorise(request, reply);
    if (!auth) return;
    try {
      const result = await service().startStudentQuizAttempt(String(auth.userId), String(auth.lessonFileId));
      reply.code(200).header('Cache-Control', 'no-store').send(result);
    } catch (error: unknown) {
      request.log.error({ err: error }, 'app_quiz.start_failed');
      reply.code(500).send({ status: 0, message: 'Could not start this assessment. Please try again.' });
    }
  });

  app.post('/app/quiz/:lessonFileId/submit', async (request: QuizRequest, reply) => {
    const auth = authorise(request, reply);
    if (!auth) return;
    const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
    const attemptId = Number(body.attempt_id);
    if (!Number.isInteger(attemptId) || attemptId <= 0) {
      reply.code(200).send({ status: 0, message: 'Start the assessment again.' });
      return;
    }
    try {
      const result = await service().submitStudentQuizAttempt(String(auth.userId), {
        lessonFileId: String(auth.lessonFileId),
        attemptId: String(attemptId),
        answers: parseAnswers(body.answers),
      });
      reply.code(200).header('Cache-Control', 'no-store').send(result);
    } catch (error: unknown) {
      request.log.error({ err: error }, 'app_quiz.submit_failed');
      reply.code(500).send({ status: 0, message: 'Could not submit your answers. Please try again.' });
    }
  });
}
