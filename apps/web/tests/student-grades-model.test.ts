// Risha 2026-12-12: PG students who sat all their papers saw only their graded assignments on
// Grades & Performance. Published exam results are now the subject-wise scores.
import { describe, expect, test } from 'vitest';

import { examResultItems, examSubjectLabel, toExamResultItem, toGradedItem } from '../src/student/pages/grades/grades-model.js';

const exam = (over: Record<string, unknown> = {}) => ({
  id: 60, title: 'Pg Diploma in Montessori Teacher Training - Regular Examination - November 2026 — Child Psychology',
  total_mark: 70, result_published: 1, result_score: 63, result_status: 'passed', date: '24/11/2026', ...over,
});

describe('exam results on the grades page', () => {
  test('the subject comes from the sitting title', () => {
    expect(examSubjectLabel(exam().title)).toBe('Child Psychology');
    expect(examSubjectLabel('Practice Exam')).toBe('Practice Exam');
  });
  test('a published paper becomes a graded item; a sealed one is left out', () => {
    expect(toExamResultItem(exam())).toMatchObject({ id: 'exam-60', title: 'Child Psychology', obtained: 63, total: 70, pct: 90, grade: 'A+', date: '24-11-2026', status: 'passed' });
    expect(toExamResultItem(exam({ result_published: 0, result_score: 0 }))).toBeNull();
    expect(toExamResultItem(exam({ total_mark: 0 }))).toBeNull();
  });
  test('one result per subject: a later sitting (supplementary) replaces the earlier one', () => {
    const items = examResultItems([
      exam({ id: 60, result_score: 20, result_status: 'failed', date: '24/11/2026' }),
      exam({ id: 90, title: 'Supplementary — Child Psychology', result_score: 50, date: '15/01/2027' }),
      exam({ id: 61, title: 'X — Child Care and Health', result_score: 56 }),
      exam({ id: 62, title: 'X — School Management', result_published: 0 }),
    ]);
    expect(items.map((i) => [i.title, i.obtained])).toEqual([['Child Psychology', 50], ['Child Care and Health', 56]]);
  });
  test("assignments still need the admin's verification to count", () => {
    expect(toGradedItem({ id: 1, title: 'Child Psychology Assignment', is_reviewed: 1, marks: '27/30', date: '10-12-2025' })).toMatchObject({ pct: 90 });
    expect(toGradedItem({ id: 2, title: 'Pending', is_reviewed: 0, marks: '/30' })).toBeNull();
  });
});
