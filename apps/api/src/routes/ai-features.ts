// LearnMate (the mobile app's AI chat) — the two endpoints the Flutter app
// calls. TTII 2026-12-25 (Naji, WhatsApp "Dashboard + Notifications + AI"):
// the chat spun forever because neither endpoint existed on the new API, so
// the app's controller crashed reading data['data'] from a 404.
//
//   GET  /ai_features/ai_chat_messages?auth_token=…   → data: [message]
//   POST /ai_features/ai_send_message (multipart: message, auth_token)
//                                                     → data.chat_history: [message]
//   message = { role: 'user' | 'assistant', content, timestamp (ISO) }
//
// Answers come from the configured OpenAI provider. While OPENAI_PROVIDER is
// 'mock' (production today — switching it on is TTII's call, it costs money)
// the assistant replies with a short "being set up" note instead of echoing the
// question back. History is kept in memory per student (the newest messages
// only); it is a convenience, not a record, so a restart clearing it is fine.

import type { FastifyInstance, FastifyRequest } from 'fastify';

import { AuthService } from '../auth/auth-service.js';
import { extractAuthToken, requireLegacyAuth } from '../auth/middleware.js';
import { env } from '../env.js';
import type { OpenAiChatMessage, OpenAiProvider } from '../integrations/contracts.js';

export interface RegisterAiFeatureRoutesOptions {
  authService?: AuthService;
  openai?: OpenAiProvider;
}

export interface LearnMateMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

const MAX_MESSAGES_PER_STUDENT = 40;
const MAX_STUDENTS_IN_MEMORY = 2000;
const MAX_QUESTION_LENGTH = 2000;
const CONTEXT_MESSAGES = 10;

export const LEARNMATE_NOT_READY_REPLY =
  "Hi! I'm LearnMate, your study assistant. I'm still being set up, so I can't answer questions just yet — " +
  'please check back soon. Meanwhile, all your lessons, notes and assessments are under My Course.';

const LEARNMATE_ERROR_REPLY = "Sorry, I couldn't answer that right now. Please try again in a minute.";

const SYSTEM_PROMPT =
  "You are LearnMate, the study assistant inside the Teachers' Training Institute of India (TTII) app. " +
  'TTII trains teachers: Montessori and early-years teacher training, AI for educators and STEM. ' +
  'Help students understand their course topics, plan classroom activities and prepare for assessments. ' +
  'Be warm, clear and practical; keep answers under 180 words unless the student asks for more. ' +
  'For fees, admissions, certificates, results or anything about their own account, ask them to contact the TTII team.';

// Insertion-ordered map used as a small LRU: a student's history moves to the
// end whenever it changes, and the oldest student drops out past the cap.
const histories = new Map<string, LearnMateMessage[]>();

function historyFor(userId: string): LearnMateMessage[] {
  return histories.get(userId) ?? [];
}

function remember(userId: string, messages: LearnMateMessage[]): LearnMateMessage[] {
  const kept = messages.slice(-MAX_MESSAGES_PER_STUDENT);
  histories.delete(userId);
  histories.set(userId, kept);
  while (histories.size > MAX_STUDENTS_IN_MEMORY) {
    const oldest = histories.keys().next().value;
    if (oldest === undefined) break;
    histories.delete(oldest);
  }
  return kept;
}

/** Test hook: forget every conversation. */
export function resetLearnMateHistories(): void {
  histories.clear();
}

async function readSendRequest(request: FastifyRequest): Promise<{ token: string; message: string }> {
  let token = extractAuthToken(request) ?? '';
  let message = '';
  if (request.isMultipart()) {
    for await (const part of request.parts()) {
      if (part.type === 'file') {
        // Not expected; drain it so the request completes.
        for await (const _chunk of part.file) { /* discard */ }
        continue;
      }
      const value = typeof part.value === 'string' ? part.value : '';
      if (part.fieldname === 'auth_token' && !token) token = value.trim();
      if (part.fieldname === 'message') message = value;
    }
  } else if (request.body && typeof request.body === 'object') {
    const body = request.body as Record<string, unknown>;
    if (!token && typeof body.auth_token === 'string') token = body.auth_token.trim();
    if (typeof body.message === 'string') message = body.message;
  }
  return { token, message: message.trim().slice(0, MAX_QUESTION_LENGTH) };
}

export function registerAiFeatureRoutes(app: FastifyInstance, options: RegisterAiFeatureRoutesOptions = {}): void {
  const authService = options.authService ?? new AuthService();
  const requireAuth = requireLegacyAuth(authService);
  const openai = options.openai;

  async function answer(userId: string, history: LearnMateMessage[]): Promise<string> {
    if (env.OPENAI_PROVIDER !== 'openai' || !openai) return LEARNMATE_NOT_READY_REPLY;
    const context: OpenAiChatMessage[] = history.slice(-CONTEXT_MESSAGES).map((m) => ({ role: m.role, content: m.content }));
    const response = await openai.createChatCompletion({
      model: env.OPENAI_DEFAULT_MODEL,
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...context],
      temperature: 0.4,
      maxTokens: 600,
      userId,
    });
    const text = response.content.trim();
    return text !== '' ? text : LEARNMATE_ERROR_REPLY;
  }

  app.get('/ai_features/ai_chat_messages', { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = String(request.authContext?.user.id ?? '');
    reply.code(200).send({ status: 1, message: 'success', data: historyFor(userId) });
  });

  app.post('/ai_features/ai_send_message', async (request, reply) => {
    let parsed: { token: string; message: string };
    try {
      parsed = await readSendRequest(request);
    } catch (error: unknown) {
      request.log.warn({ err: error }, 'learnmate.bad_request');
      reply.code(200).send({ status: 0, message: 'Could not read your message.', data: { chat_history: [] } });
      return;
    }
    const authContext = parsed.token ? await authService.authenticateAuthToken(parsed.token) : null;
    if (!authContext) {
      reply.code(401).send({ status: 0, message: 'User not authenticated!', data: { chat_history: [] } });
      return;
    }
    const userId = String(authContext.user.id);
    const before = historyFor(userId);
    if (parsed.message === '') {
      reply.code(200).send({ status: 0, message: 'Type a question first.', data: { chat_history: before } });
      return;
    }

    const withQuestion = [...before, { role: 'user' as const, content: parsed.message, timestamp: new Date().toISOString() }];
    let replyText: string;
    try {
      replyText = await answer(userId, withQuestion);
    } catch (error: unknown) {
      request.log.error({ err: error }, 'learnmate.answer_failed');
      replyText = LEARNMATE_ERROR_REPLY;
    }
    const chatHistory = remember(userId, [
      ...withQuestion,
      { role: 'assistant', content: replyText, timestamp: new Date().toISOString() },
    ]);
    reply.code(200).send({ status: 1, message: 'success', data: { chat_history: chatHistory } });
  });
}
