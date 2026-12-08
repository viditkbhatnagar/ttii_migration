/* eslint-disable @typescript-eslint/require-await -- in-memory fakes mirror async Prisma */
// Naji 2026-12-08: the short certification courses (Certificate level) get a landscape
// "Certificate of Completion" and no marksheet; every design prints the signatory's designation.
import PDFDocument from 'pdfkit';
import { PDFDocument as PdfLib } from 'pdf-lib';
import type { PrismaClient } from '@prisma/client';
import { describe, expect, test } from 'vitest';

import { completionSentence, durationAdjective } from '../../src/integrations/credential-completion-design.js';
import { designFor, type CredentialDesignAssets } from '../../src/integrations/credential-design-assets.js';
import {
  artworkProblem, bakedTextFor, designOrientation, fontsCover, renderDesignedCredential, type DesignFonts, type DesignInput,
} from '../../src/integrations/credential-design-pdf.js';
import type { CredentialEligibilityService } from '../../src/operations/credential-eligibility-service.js';
import { CredentialIssueService } from '../../src/operations/credential-issue-service.js';

const FONTS: DesignFonts = { medium: 'Helvetica', semibold: 'Helvetica-Bold', serif: 'Times-Roman' };

/** A one-page artwork of the given size with one live text line, like an Illustrator export. */
async function artwork(size: [number, number], line: string): Promise<Buffer> {
  const doc = new PDFDocument({ size, margin: 0 });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve) => { doc.on('data', (c: Buffer) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); });
  doc.font('Helvetica').fontSize(14).text(line, 300, 240, { lineBreak: false });
  doc.end();
  return done;
}
const LANDSCAPE: [number, number] = [841.89, 595.28];
const PORTRAIT: [number, number] = [595.28, 841.89];

const input: DesignInput = {
  docType: 'certificate', documentNo: 'TTII/CERT/2026/000026', issueDate: '15-08-2026', printedName: 'Aleena M P', enrolmentNo: 'TICAIA2610035',
  programme: 'Certification in Advanced Ai Educator', durationText: '45 Days', creditsTotal: null, cgpa: '', cgpaScale: 10, grade: '', examSession: '',
  parentName: '', dateOfBirth: '', centreCode: '', academicSession: '', subjects: [], qrPng: null, signature: null, signatoryDesignation: 'Dean of Academics',
};

describe('which design prints', () => {
  test('a Certificate-level course gets the Certificate of Completion; Diploma / PG / Degree keep the portrait certificate', () => {
    expect(designFor('certificate', 'Certificate')).toBe('ttii-certificate-completion');
    expect(designFor('certificate', ' certificate ')).toBe('ttii-certificate-completion');
    expect(designFor('certificate', 'Diploma')).toBe('ttii-certificate');
    expect(designFor('certificate', 'PG Diploma')).toBe('ttii-certificate');
    expect(designFor('certificate', null)).toBe('ttii-certificate');
    expect(designOrientation('ttii-certificate-completion')).toBe('landscape');
    expect(designOrientation('ttii-marksheet-diploma')).toBe('portrait');
  });
  test('the completion design needs the serif font too', () => {
    expect(fontsCover('ttii-certificate-completion', FONTS)).toBe(true);
    expect(fontsCover('ttii-certificate-completion', { medium: 'Helvetica', semibold: 'Helvetica-Bold' })).toBe(false);
    expect(fontsCover('ttii-certificate', { medium: 'Helvetica', semibold: 'Helvetica-Bold' })).toBe(true);
    expect(fontsCover('ttii-certificate', null)).toBe(false);
  });
});

describe('the completion sentence', () => {
  test('course length reads as in Naji\'s sample', () => {
    expect(durationAdjective('45 Days')).toBe('45-day');
    expect(durationAdjective('30 days')).toBe('30-day');
    expect(durationAdjective('6 Weeks')).toBe('6-week');
    expect(durationAdjective('3 Months')).toBe('3-month');
    expect(durationAdjective('1 Year')).toBe('1-year');
    expect(durationAdjective('Self paced')).toBe('');
    expect(durationAdjective('')).toBe('');
    expect(completionSentence('45 Days')).toBe('has successfully completed the 45-day course');
    expect(completionSentence('')).toBe('has successfully completed the');
  });
});

describe('artwork orientation and baked text', () => {
  test('portrait / landscape / either are checked per design', async () => {
    const make = async (size: [number, number]) => { const d = await PdfLib.create(); d.addPage(size); return d; };
    expect(artworkProblem(await make(LANDSCAPE), 'landscape')).toBeNull();
    expect(artworkProblem(await make(PORTRAIT), 'landscape')).toMatch(/A4 landscape/);
    expect(artworkProblem(await make(LANDSCAPE))).toMatch(/A4 portrait/);
    expect(artworkProblem(await make(LANDSCAPE), 'any')).toBeNull();
    expect(artworkProblem(await make(PORTRAIT), 'any')).toBeNull();
    expect(artworkProblem(await make([612, 792]), 'any')).toMatch(/portrait or landscape/);
  });
  test('"Controller of Examinations" is replaced only when a designation prints', () => {
    expect(bakedTextFor('ttii-marksheet-diploma', { signatoryDesignation: 'Dean of Academics' })).toEqual(['Controller of Examinations']);
    expect(bakedTextFor('ttii-marksheet-diploma', { signatoryDesignation: '' })).toEqual([]);
    expect(bakedTextFor('ttii-certificate', { signatoryDesignation: 'Dean of Academics' })).toContain('Controller of Examinations');
    expect(bakedTextFor('ttii-certificate', {})).not.toContain('Controller of Examinations');
    expect(bakedTextFor('ttii-certificate-completion', {})).toEqual(['has successfully completed the']);
  });
});

describe('rendering the Certificate of Completion', () => {
  test('lays the details over the landscape artwork and keeps its size', async () => {
    const pdf = await renderDesignedCredential('ttii-certificate-completion', await artwork(LANDSCAPE, 'has successfully completed the'), input, FONTS, 'Certificate TTII/CERT/2026/000026');
    const doc = await PdfLib.load(pdf);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(Math.round(width)).toBe(842);
    expect(Math.round(height)).toBe(595);
    expect(doc.getTitle()).toBe('Certificate TTII/CERT/2026/000026');
  });
  test('portrait artwork or a missing serif is refused (the caller falls back to the built-in layout)', async () => {
    await expect(renderDesignedCredential('ttii-certificate-completion', await artwork(PORTRAIT, 'x'), input, FONTS, 't')).rejects.toThrow(/A4 landscape/);
    await expect(renderDesignedCredential('ttii-certificate-completion', await artwork(LANDSCAPE, 'x'), input, { medium: 'Helvetica', semibold: 'Helvetica-Bold' }, 't')).rejects.toThrow(/Gloock/);
  });
});

// ── Issue readiness for a Certificate-level course ───────────────────────────
type Row = Record<string, unknown>;
const signatory: Row = {
  id: 11, category: 'signatory', name: 'Risha Sheikh', offering_id: null, version: 1, effective_from: null, is_active: true, deleted_at: null,
  data: JSON.stringify({ designation: 'Dean of Academics', validFrom: '', validTo: null, signatureKey: 'sig.png' }),
};
function fakePrisma(courseTitle: string): PrismaClient {
  return {
    credential_config: {
      findMany: async ({ where }: { where: { category: string } }) => (where.category === 'signatory' ? [signatory] : []),
      findFirst: async () => null,
    },
    credential_offering_settings: { findMany: async () => [], findUnique: async () => null },
    course: { findMany: async () => [{ id: 24, title: courseTitle, duration: '45 Days' }] },
    offerings: { findMany: async () => [] },
    certification_partners: { findMany: async () => [{ id: 1, partner_code: 'TTII' }] },
    certificate_combination_partners: { findMany: async () => [{ combination_id: 3 }] },
    certificate_combinations: { findMany: async () => [{ id: 3, course_id: 24 }] },
  } as unknown as PrismaClient;
}
const assets = (fonts: DesignFonts | null): CredentialDesignAssets => ({ artwork: async () => Buffer.from('%PDF-1.7 fake'), fonts: async () => fonts });
const eligibility = { evaluate: async () => [] } as unknown as CredentialEligibilityService;
const readiness = async (title: string, fonts: DesignFonts | null) => {
  const out = await new CredentialIssueService(fakePrisma(title), { now: () => new Date('2026-12-08T06:00:00Z'), assets: assets(fonts), eligibility }).issueReadiness();
  return new Map((out.data?.rows ?? []).map((r) => [r.docType, r]));
};

describe('issue readiness of a certification course', () => {
  test('no marksheet for a Certificate-level course; the certificate is ready once Gloock is installed', async () => {
    const rows = await readiness('Certification in Advanced Ai Educator', FONTS);
    expect(rows.get('marksheet')?.canIssue).toBe(false);
    expect(rows.get('marksheet')?.reason).toMatch(/not issued for certificate courses/);
    expect(rows.get('certificate')).toMatchObject({ canIssue: true });
    const noSerif = await readiness('Certification in Advanced Ai Educator', { medium: Buffer.from('m'), semibold: Buffer.from('s') });
    expect(noSerif.get('certificate')).toMatchObject({ canIssue: false });
  });
  test('a Diploma course still gets its marksheet and needs no serif', async () => {
    const rows = await readiness('Diploma in Montessori Teacher Training', { medium: Buffer.from('m'), semibold: Buffer.from('s') });
    expect(rows.get('marksheet')).toMatchObject({ canIssue: true });
    expect(rows.get('certificate')).toMatchObject({ canIssue: true });
  });
});
