/* eslint-disable @typescript-eslint/require-await -- in-memory fakes mirror async Prisma */
// Naji 2026-12-09: on the Enrollments page an AI-course enrolment showed the student's
// PG Diploma offering, combination and fee, because every enrolment read users.application_id
// (the student's FIRST application). Each enrolment now reads its own course's application.
import type { PrismaClient } from '@prisma/client';
import { describe, expect, test } from 'vitest';

import { pickEnrolmentApplication } from '../../src/operations/enrolment-application.js';
import { OperationsService } from '../../src/operations/operations-service.js';

const saranya = { id: 244, application_id: 90, user_email: 'saranya@example.com', email: null };
const apps = [
  { id: 90, student_id: 244, course_id: 18, user_email: 'saranya@example.com', offering_id: 5, certificate_combination_id: 7, application_final_fee: 38000, payment_plan: null },
  { id: 300, student_id: 244, course_id: 25, user_email: 'saranya@example.com', offering_id: 9, certificate_combination_id: 1, application_final_fee: 2999, payment_plan: null },
];

describe('pickEnrolmentApplication', () => {
  test('each course gets its own application, not the first one', () => {
    expect(pickEnrolmentApplication(apps, saranya, 18)?.id).toBe(90);
    expect(pickEnrolmentApplication(apps, saranya, 25)?.id).toBe(300);
  });

  test('a course with no application of its own shows none (never the other course\'s)', () => {
    expect(pickEnrolmentApplication(apps, saranya, 23)).toBeUndefined();
    expect(pickEnrolmentApplication(apps, saranya, null)).toBeUndefined();
  });

  test('student_id beats users.application_id beats an email-only application; newest wins a tie', () => {
    const user = { id: 5, application_id: 11, user_email: 'A@x.com ', email: null };
    const byEmail = { id: 12, student_id: null, course_id: 25, user_email: 'a@x.com' };
    const byPointer = { id: 11, student_id: null, course_id: 25, user_email: 'other@x.com' };
    const byStudent = { id: 10, student_id: 5, course_id: 25, user_email: null };
    const newerByStudent = { id: 14, student_id: 5, course_id: 25, user_email: null };
    const someoneElse = { id: 13, student_id: 6, course_id: 25, user_email: 'a@x.com' };
    expect(pickEnrolmentApplication([byEmail, someoneElse], user, 25)?.id).toBe(12);
    expect(pickEnrolmentApplication([byEmail, byPointer], user, 25)?.id).toBe(11);
    expect(pickEnrolmentApplication([byEmail, byPointer, byStudent], user, 25)?.id).toBe(10);
    expect(pickEnrolmentApplication([byStudent, newerByStudent], user, 25)?.id).toBe(14);
    expect(pickEnrolmentApplication([someoneElse], user, 25)).toBeUndefined();
  });

  test('a legacy users.application_id with no course on file still counts', () => {
    const legacy = { id: 11, student_id: null, course_id: null, user_email: null };
    expect(pickEnrolmentApplication([legacy], { id: 5, application_id: 11, user_email: null, email: null }, 16)?.id).toBe(11);
  });
});

describe('Enrollments page (listAdminEnrollments)', () => {
  test('the AI enrolment shows its own offering, combination and fee; the PG one keeps PG', async () => {
    const prisma = {
      enrol: { findMany: async () => [
        { id: 265, user_id: 244, course_id: 25, batch_id: null, enrollment_id: 'TICAE26100187' },
        { id: 171, user_id: 244, course_id: 18, batch_id: null, enrollment_id: 'TIPDMT26030095' },
      ] },
      users: { findMany: async () => [{ id: 244, name: 'SARANYA S', user_email: 'saranya@example.com', email: null, application_id: 90 }] },
      course: { findMany: async () => [{ id: 25, title: 'Certification in Ai - Early Childhood Educator', total_amount: null }, { id: 18, title: 'PG Diploma in Montessori Teacher Training', total_amount: null }] },
      batch: { findMany: async () => [] },
      applications: { findMany: async () => apps },
      offerings: { findMany: async () => [
        { id: 5, title: 'PG Diploma in Montessori Teacher Training - Mar 26', offering_code: 'PG-MAR26', pricing_amount: null },
        { id: 9, title: 'Certification in Ai for Early Years', offering_code: 'AI-EY', pricing_amount: null },
      ] },
      certificate_combinations: { findMany: async () => [{ id: 7, combination_code: 'TTII + MSU + KHDA' }, { id: 1, combination_code: 'TTII' }] },
      offering_certificate_packages: { findMany: async () => [] },
      video_progress_status: { groupBy: async () => [] },
      lesson: { findMany: async () => [] },
      lesson_files: { groupBy: async () => [] },
    } as unknown as PrismaClient;

    const rows = (await new OperationsService(prisma).listAdminEnrollments()) as unknown as Array<Record<string, unknown>>;
    const ai = rows.find((r) => r.id === 265);
    const pg = rows.find((r) => r.id === 171);
    expect(ai).toMatchObject({ course_offering: 'Certification in Ai for Early Years', combination_title: 'TTII', course_fee: 2999 });
    expect(pg).toMatchObject({ course_offering: 'PG Diploma in Montessori Teacher Training - Mar 26', combination_title: 'TTII + MSU + KHDA', course_fee: 38000 });
  });

  test('an application saved without a course takes its offering\'s course (Sandra N M)', async () => {
    const prisma = {
      enrol: { findMany: async () => [{ id: 200, user_id: 309, course_id: 16, batch_id: null, enrollment_id: 'TIDMT26070142' }] },
      users: { findMany: async () => [{ id: 309, name: 'Sandra N M', user_email: 's@example.com', email: null, application_id: 203 }] },
      course: { findMany: async () => [{ id: 16, title: 'Diploma in Montessori Teacher Training', total_amount: null }] },
      batch: { findMany: async () => [] },
      applications: { findMany: async () => [{ id: 203, student_id: 309, course_id: null, user_email: 's@example.com', offering_id: 17, certificate_combination_id: null, application_final_fee: null, payment_plan: null }] },
      offerings: { findMany: async () => [{ id: 17, title: 'Diploma in Montessori Teacher Training - July 2026', offering_code: 'DMT-JUL26', pricing_amount: null, course_id: 16 }] },
      certificate_combinations: { findMany: async () => [] },
      offering_certificate_packages: { findMany: async () => [] },
      video_progress_status: { groupBy: async () => [] },
      lesson: { findMany: async () => [] },
      lesson_files: { groupBy: async () => [] },
    } as unknown as PrismaClient;
    const rows = (await new OperationsService(prisma).listAdminEnrollments()) as unknown as Array<Record<string, unknown>>;
    expect(rows[0]).toMatchObject({ course_offering: 'Diploma in Montessori Teacher Training - July 2026' });
  });
});

describe('learner self-enrolment (Naji 2026-12-09: switched off for now)', () => {
  test('a request from the student portal is refused and no lead is created', async () => {
    let created = 0;
    const prisma = {
      users: { findFirst: async () => ({ id: 244, name: 'SARANYA S', email: '', user_email: 's@example.com', phone: '9800000000', country_code: '91' }) },
      enrol: { findFirst: async () => null },
      applications: { findFirst: async () => null, create: async () => { created += 1; return { id: 1 }; } },
    } as unknown as PrismaClient;
    const res = await new OperationsService(prisma).requestEnrolmentByStudent('244', '25');
    expect(res).toMatchObject({ status: 0, message: expect.stringContaining('contact the TTII admissions team') as unknown });
    expect(created).toBe(0);
  });
});
