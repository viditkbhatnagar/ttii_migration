/* eslint-disable @typescript-eslint/require-await -- in-memory fakes mirror async Prisma */
import type { PrismaClient } from '@prisma/client';
import { describe, expect, test } from 'vitest';

import type { CredentialDesignAssets } from '../../src/integrations/credential-design-assets.js';
import type { CredentialEligibilityService } from '../../src/operations/credential-eligibility-service.js';
import { CredentialIssueService } from '../../src/operations/credential-issue-service.js';

type Row = Record<string, unknown>;
const NOW = new Date('2026-11-27T06:00:00Z');
const PDF = Buffer.from('%PDF-1.7 fake');

function config(rows: Row[]) {
  return {
    findMany: async ({ where }: { where: { category: string; id?: { in: number[] } } }) =>
      rows.filter((r) => r.category === where.category && (!where.id || where.id.in.includes(r.id as number))),
    findFirst: async () => null,
  };
}
const signatory = (id: number, data: Row): Row => ({
  id, category: 'signatory', name: `Sig ${id}`, offering_id: null, version: 1, effective_from: null, is_active: true, deleted_at: null,
  data: JSON.stringify({ designation: 'Controller of Examinations', validFrom: '', validTo: null, signatureKey: null, ...data }),
});
const template = (id: number, data: Row): Row => ({
  id, category: 'template', name: 'T', offering_id: null, version: 1, effective_from: null, is_active: true, deleted_at: null,
  data: JSON.stringify({ docType: 'certificate', level: null, fields: [], signatoryIds: [], backContent: '', backgroundKey: null, courseId: 10, ...data }),
});

function fakePrisma(rows: Row[]): PrismaClient {
  return {
    credential_config: config(rows),
    credential_offering_settings: { findMany: async () => [], findUnique: async () => null },
    course: { findMany: async () => [{ id: 10, title: 'Diploma in Montessori', duration: '1 year' }] },
    offerings: { findMany: async () => [] },
    certification_partners: { findMany: async () => [{ id: 1, partner_code: 'TTII' }] },
    certificate_combination_partners: { findMany: async () => [{ combination_id: 3 }] },
    certificate_combinations: { findMany: async () => [{ id: 3, course_id: 10 }] },
  } as unknown as PrismaClient;
}

const assets = (ok: boolean): CredentialDesignAssets => ({
  artwork: async () => (ok ? PDF : null),
  fonts: async () => (ok ? { medium: Buffer.from('m'), semibold: Buffer.from('s') } : null),
});

const readyLearner = {
  status: 'Ready', docs: [], failure: '', criteria: [], academic: { subjects: [], values: {} },
  candidate: { enrolId: 1, courseId: 10, courseTitle: 'Diploma in Montessori', offeringId: null, centreId: null, learnerName: 'A', userId: 5 },
};
const eligibility = { evaluate: async () => [readyLearner] } as unknown as CredentialEligibilityService;

const issueWith = (rows: Row[], ok: boolean) =>
  new CredentialIssueService(fakePrisma(rows), { now: () => NOW, assets: assets(ok), eligibility });

describe('issue readiness (signature image + design)', () => {
  test('issue is refused with no active signatory carrying a signature image', async () => {
    const out = await issueWith([signatory(1, {})], true).issue(1, [1], ['certificate']);
    expect(out.status).toBe(0);
    expect(out.message).toBe('Add an active signatory with a signature image in Settings > Signatories before issuing.');
  });

  test('a signatory not valid today does not count', async () => {
    const out = await issueWith([signatory(1, { signatureKey: 'k', validTo: '2026-01-01' })], true).issue(1, [1], ['certificate']);
    expect(out.message).toMatch(/signature image/);
  });

  test('a signatory limited by the template must be one of the template’s', async () => {
    const rows = [signatory(1, { signatureKey: 'k' }), signatory(2, {}), template(7, { signatoryIds: [2] })];
    const out = await issueWith(rows, true).issue(1, [1], ['certificate']);
    expect(out.message).toMatch(/signature image/);
  });

  test('no custom template and no built-in artwork/fonts refuses with the document type and course', async () => {
    const out = await issueWith([signatory(1, { signatureKey: 'k' })], false).issue(1, [1], ['certificate']);
    expect(out.status).toBe(0);
    expect(out.message).toMatch(/^No template is available for certificate of Diploma in Montessori/);
  });

  test('readiness read: built-in design ok, provisional needs no artwork, missing artwork blocks only designed types', async () => {
    const rows = [signatory(1, { signatureKey: 'k' })];
    const good = await issueWith(rows, true).issueReadiness();
    expect(good.data?.rows.every((r) => r.canIssue)).toBe(true);
    const bad = await issueWith(rows, false).issueReadiness();
    const byType = Object.fromEntries((bad.data?.rows ?? []).map((r) => [r.docType, r]));
    expect(byType.certificate).toMatchObject({ canIssue: false });
    expect(byType.marksheet).toMatchObject({ canIssue: false });
    expect(byType.provisional).toMatchObject({ canIssue: true, reason: '' });
  });

  test('readiness read: a custom template makes the type issuable without built-in files, but not without a signature', async () => {
    const withTemplate = [signatory(1, { signatureKey: 'k' }), template(7, {})];
    const ok = await issueWith(withTemplate, false).issueReadiness();
    expect(ok.data?.rows.find((r) => r.docType === 'certificate')?.canIssue).toBe(true);
    const unsigned = await issueWith([signatory(1, {}), template(7, {})], true).issueReadiness();
    expect(unsigned.data?.rows.every((r) => !r.canIssue && /signature image/.test(r.reason))).toBe(true);
  });
});
