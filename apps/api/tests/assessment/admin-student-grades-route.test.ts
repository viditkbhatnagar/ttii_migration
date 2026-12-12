// Risha 2026-12-12: the admin student view shows the student's Grades & Performance data, read
// through the student's own exam list and assignments. Admin roles only; students get 403.
import Fastify from 'fastify';
import { describe, expect, test } from 'vitest';

import type { AuthService } from '../../src/auth/auth-service.js';
import type { AssessmentService } from '../../src/assessment/assessment-service.js';
import { registerAssessmentRoutes } from '../../src/routes/assessment.js';

async function buildApp() {
  const calls: string[] = [];
  const authService = {
    authenticateAuthToken: (token: string) => Promise.resolve(
      token === 'admin' ? { user: { id: 1, role_id: 1 } } : token === 'student' ? { user: { id: 153, role_id: 2 } } : null,
    ),
    logRbacDenied: () => Promise.resolve(),
  } as unknown as AuthService;
  const assessmentService = {
    listExams: (userId: string) => {
      calls.push(`exams:${userId}`);
      return Promise.resolve({
        upcoming_exams: [{ id: 70, title: 'X — Future', is_submitted: 0 }],
        expired_exams: [
          { id: 60, title: 'X — Child Psychology', is_submitted: 1, result_published: 1, result_score: 60, total_mark: 70 },
          { id: 61, title: 'X — Child Care', is_submitted: 1, result_published: 0 },
          { id: 62, title: 'X — Missed', is_submitted: 0 },
        ],
      });
    },
    listAssignments: (userId: string) => {
      calls.push(`assignments:${userId}`);
      return Promise.resolve({ completed: [{ id: 5, title: 'A', is_reviewed: 1, marks: '27/30' }], current: [], upcoming: [] });
    },
  } as unknown as AssessmentService;
  const app = Fastify();
  await app.register((instance, _opts, done) => { registerAssessmentRoutes(instance, { authService, assessmentService }); done(); }, { prefix: '/api' });
  await app.ready();
  return { app, calls };
}

describe('GET /api/admin/students/grades', () => {
  test('returns the student\'s submitted papers (published or not) and completed assignments', async () => {
    const { app, calls } = await buildApp();
    const res = await app.inject({ method: 'GET', url: '/api/admin/students/grades', query: { auth_token: 'admin', id: '153' } });
    const body = res.json<{ status: number; data: { exams: Array<{ id: number }>; assignments: unknown[] } }>();
    expect(body.status).toBe(1);
    expect(body.data.exams.map((e) => e.id)).toEqual([60, 61]);
    expect(body.data.assignments).toHaveLength(1);
    expect(calls).toEqual(['exams:153', 'assignments:153']);
  });
  test('a student cannot read it', async () => {
    const { app } = await buildApp();
    const res = await app.inject({ method: 'GET', url: '/api/admin/students/grades', query: { auth_token: 'student', id: '153' } });
    expect(res.statusCode).toBe(403);
  });
});
