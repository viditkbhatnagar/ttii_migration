import { describe, expect, test } from 'vitest';

import type { IssueReadinessRow, ReadyRow } from '../src/admin/pages/credentials/credential-issue-types.js';
import {
  EMPTY_READY_FILTERS, STAGES, TTII_DIRECT, centreLabel, filterReady, generateBlockReason, stageCounts,
} from '../src/admin/pages/credentials/ready/ready-model.js';

const row = (over: Partial<ReadyRow>): ReadyRow => ({
  enrolId: 1, learner: 'A', enrolmentNo: 'E1', course: 'Montessori', courseId: 10, offeringId: 1, batch: 'B', centre: '', centreId: null, completionDate: '2026-05-01',
  examSession: '', status: 'Ready', percent: 100, failure: '', cgpa: '', grade: '', daysWaiting: 5, nameConfirmed: false, printedName: '', address: '', holdReason: '',
  heldSince: '', hasOverride: false, issuedTypes: [], ...over,
});

describe('Ready to Issue model', () => {
  test('Rule missing is its own stage and is counted apart from Not Eligible / In Progress', () => {
    expect(STAGES).toContain('Rule missing');
    const rows = [row({ enrolId: 1, status: 'Rule missing' }), row({ enrolId: 2, status: 'Not Eligible' }), row({ enrolId: 3, status: 'In Progress' }), row({ enrolId: 4, status: 'Rule missing' })];
    expect(stageCounts(rows, EMPTY_READY_FILTERS)).toEqual({ Ready: 0, 'On Hold': 0, 'Not Eligible': 1, 'In Progress': 1, 'Rule missing': 2 });
  });

  test('a learner without a centre is TTII direct, including as a filter value', () => {
    expect(centreLabel('')).toBe(TTII_DIRECT);
    expect(centreLabel('  ')).toBe('TTII direct');
    expect(centreLabel('Kochi')).toBe('Kochi');
    const rows = [row({ enrolId: 1, centre: '' }), row({ enrolId: 2, centre: 'Kochi' })];
    expect(filterReady(rows, 'Ready', { ...EMPTY_READY_FILTERS, centre: 'TTII direct' }).map((r) => r.enrolId)).toEqual([1]);
  });

  test('generate is blocked with the server reason when the course cannot print that document', () => {
    const readiness: IssueReadinessRow[] = [
      { courseId: 10, course: 'Montessori', docType: 'certificate', canIssue: false, reason: 'Add an active signatory with a signature image in Settings > Signatories before issuing.' },
      { courseId: 10, course: 'Montessori', docType: 'marksheet', canIssue: true, reason: '' },
    ];
    const rows = [row({})];
    expect(generateBlockReason('certificate', rows, readiness)).toMatch(/signature image/);
    expect(generateBlockReason('both', rows, readiness)).toMatch(/signature image/);
    expect(generateBlockReason('marksheet', rows, readiness)).toBe('');
    expect(generateBlockReason('provisional', rows, readiness)).toBe('');
  });
});
