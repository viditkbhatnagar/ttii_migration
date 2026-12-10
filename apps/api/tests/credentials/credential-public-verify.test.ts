/* eslint-disable @typescript-eslint/require-await -- in-memory fakes mirror async Prisma */
// Naji 2026-12-10, verification page redesign: a typed ID needs one word of the learner's name,
// the completion certificate shows no grades, superseded pages name the replacement, and the
// overall grade carries its description from the grading scheme.
import type { PrismaClient } from '@prisma/client';
import { describe, expect, test } from 'vitest';

import { nameWordMatches, publicProjection, type CredentialSnapshot } from '../../src/operations/credential-issue-model.js';
import { CredentialPublicService, NAME_REQUIRED_MESSAGE } from '../../src/operations/credential-public-service.js';
import { parseGradingInput } from '../../src/operations/credential-settings-model.js';

type Row = Record<string, unknown>;
const snapshot: CredentialSnapshot = {
  learner: 'Suzmin Fathima', printedName: 'SUZMIN FATHIMA', enrolmentNo: 'TIDMT25120082', programme: 'Diploma in Montessori Teacher Training', batch: 'B', centre: 'C',
  level: 'Diploma', durationText: '6 Months', creditsTotal: null, cgpa: '10.00', grade: 'O', result: 'Pass', examSession: 'October 2026', completionDate: '2026-11-30',
  subjects: [], gradingName: 'TTII 10-point', ruleVersion: 1, template: { id: null, name: 'TTII', version: null, docType: 'certificate' }, signatoryIds: [],
  issueDate: '2026-12-07', generatedAt: '2026-12-07T00:00:00Z', cgpaScale: 10,
};
const input = (over: Partial<Parameters<typeof publicProjection>[0]> = {}) => ({
  verificationId: 'TTII-V9BD-VCCY-DVB2', status: 'valid', docType: 'certificate', documentNo: 'TI-CER-2026-0002', issueDate: '2026-12-07', revokedAt: '',
  replacedByVerificationId: '', snapshot, ...over,
});

describe('name check for a typed ID', () => {
  test('any one word of the printed or legal name, any case, ignoring punctuation', () => {
    expect(nameWordMatches('fathima', ['SUZMIN FATHIMA'])).toBe(true);
    expect(nameWordMatches(' Suzmin. ', ['SUZMIN FATHIMA'])).toBe(true);
    expect(nameWordMatches('Fathima K', ['SUZMIN FATHIMA'])).toBe(true);
    expect(nameWordMatches('Fathim', ['SUZMIN FATHIMA'])).toBe(false);
    expect(nameWordMatches('S', ['S RAJ'])).toBe(false); // a single initial is not enough
    expect(nameWordMatches('', ['SUZMIN FATHIMA'])).toBe(false);
  });
});

describe('public projection for the redesigned page', () => {
  test('a graded certificate carries the CGPA scale and the grade description', () => {
    const p = publicProjection(input({ gradeLabel: 'Outstanding' }));
    expect(p).toMatchObject({ kind: 'graded', cgpa: '10.00', cgpaScale: 10, grade: 'O', gradeLabel: 'Outstanding', docTypeLabel: 'Certificate', enrolment: '••••0082' });
  });
  test('a Certificate-level certificate is a completion certificate with no grades', () => {
    const p = publicProjection(input({ snapshot: { ...snapshot, level: 'Certificate', durationText: '45 Days', cgpa: '', grade: '' }, learningHours: 60 }));
    expect(p).toMatchObject({ kind: 'completion', docTypeLabel: 'Certificate of completion', durationText: '45 Days', learningHours: 60, completionDate: '2026-11-30' });
    expect(p.cgpa).toBeUndefined();
    expect(p.grade).toBeUndefined();
  });
  test('superseded names the replacement number and date, still no marks', () => {
    const p = publicProjection(input({ status: 'superseded', replacedByVerificationId: 'TTII-NEW', replacedByDocumentNo: 'TI-CER-2026-0002-R1', replacedOn: '2027-01-15' }));
    expect(p).toMatchObject({ status: 'superseded', replacedBy: 'TTII-NEW', replacedByDocumentNo: 'TI-CER-2026-0002-R1', replacedOn: '2027-01-15', documentNo: 'TI-CER-2026-0002', issueDate: '2026-12-07' });
    expect(p.cgpa).toBeUndefined();
    expect(p.enrolment).toBeUndefined();
  });
});

function fake(doc: Row | null, gradingBands: Row[] = [], hours: number | null = null) {
  const scans: Row[] = [];
  const prisma = {
    credential_documents: {
      findUnique: async ({ where }: { where: Row }) => (doc && (where.verification_id === doc.verification_id || where.id === doc.id) ? doc : null),
      findFirst: async () => null,
      update: async () => undefined,
    },
    credential_scans: { create: async ({ data }: { data: Row }) => { const r = { id: scans.length + 1, ...data }; scans.push(r); return r; }, findMany: async () => [] },
    credential_scan_alerts: { create: async () => undefined },
    credential_notifications: { findUnique: async () => null, create: async () => undefined },
    credential_config: { findFirst: async () => ({ data: JSON.stringify({ bands: gradingBands }) }) },
    course: { findUnique: async () => ({ total_learning_hours: hours }) },
  };
  return { prisma: prisma as unknown as PrismaClient, scans };
}
const doc: Row = {
  id: 1, enrol_id: 9, course_id: 16, doc_type: 'certificate', status: 'valid', verification_id: 'TTII-V9BD-VCCY-DVB2', document_no: 'TI-CER-2026-0002',
  issue_date: new Date(Date.UTC(2026, 11, 7)), snapshot: JSON.stringify(snapshot), scan_count: 0, replaced_by_id: null, revoked_at: null,
};
const ctx = { ip: '1.2.3.4', userAgent: 'Mozilla/5.0 (iPhone)' };

describe('lookup', () => {
  test('a QR scan needs no name; the grade description comes from the scheme', async () => {
    const f = fake(doc, [{ min: 90, max: 100, grade: 'O', points: 10, label: 'Outstanding' }]);
    const out = await new CredentialPublicService(f.prisma).lookup('TTII-V9BD-VCCY-DVB2', { ...ctx, method: 'qr' });
    expect(out.data).toMatchObject({ status: 'valid', gradeLabel: 'Outstanding' });
  });
  test('a typed ID without a name is refused before any lookup', async () => {
    const f = fake(doc);
    const out = await new CredentialPublicService(f.prisma).lookup('TTII-V9BD-VCCY-DVB2', { ...ctx, method: 'manual' });
    expect(out).toMatchObject({ status: 0, message: NAME_REQUIRED_MESSAGE });
    expect(f.scans).toHaveLength(0);
  });
  test('a typed ID with the wrong name reads exactly like an unknown ID and is logged as not found', async () => {
    const f = fake(doc);
    const out = await new CredentialPublicService(f.prisma).lookup('TTII-V9BD-VCCY-DVB2', { ...ctx, method: 'manual', name: 'Priya' });
    expect(out.data).toEqual({ verificationId: 'TTII-V9BD-VCCY-DVB2', status: 'not_found' });
    expect(f.scans[0]).toMatchObject({ status: 'not_found', document_id: null, method: 'manual' });
  });
  test('a typed ID with one right word verifies', async () => {
    const f = fake(doc);
    const out = await new CredentialPublicService(f.prisma).lookup('ttii-v9bd-vccy-dvb2', { ...ctx, method: 'manual', name: 'fathima' });
    expect(out.data).toMatchObject({ status: 'valid', learner: 'SUZMIN FATHIMA' });
  });
});

describe('grading scheme band description', () => {
  test('is kept (trimmed to 60) and optional', () => {
    const parsed = parseGradingInput({ name: 'G', data: { scaleMax: 10, passMinimum: 40, bands: [
      { min: 90, max: 100, grade: 'O', points: 10, label: '  Outstanding ' }, { min: 0, max: 89.99, grade: 'A', points: 8 },
    ] } });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.data.bands[0]).toMatchObject({ grade: 'O', label: 'Outstanding' });
      expect(parsed.value.data.bands[1]).not.toHaveProperty('label');
    }
  });
});
