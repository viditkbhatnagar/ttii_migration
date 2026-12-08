/**
 * TTII's built-in certificate / marksheet designs as the Settings > Templates tab shows them.
 * They are not DB rows: the artwork lives under CREDENTIAL_ASSETS_DIR (see credential-design-assets.ts)
 * and is used automatically when no custom template applies.
 */

import type { CredentialDesignAssets } from './credential-design-assets.js';
import { fontsCover, renderDesignedCredential, type DesignId, type DesignInput } from './credential-design-pdf.js';

export interface BuiltInTemplateView {
  id: DesignId;
  name: string;
  docType: 'certificate' | 'marksheet';
  appliesTo: string;
  builtIn: true;
  active: true;
  /** Whether the artwork (and General Sans fonts) exist on this server. */
  available: boolean;
  note: string;
}

const NOTE = 'Used automatically when no custom template applies.';
const BUILT_IN: ReadonlyArray<Pick<BuiltInTemplateView, 'id' | 'name' | 'docType' | 'appliesTo'>> = [
  { id: 'ttii-certificate', name: 'TTII Certificate (built-in design)', docType: 'certificate', appliesTo: 'Levels: Diploma, PG Diploma, Degree' },
  { id: 'ttii-certificate-completion', name: 'TTII Certificate of Completion (built-in design)', docType: 'certificate', appliesTo: 'Level: Certificate (AI / STEM courses)' },
  { id: 'ttii-marksheet-diploma', name: 'TTII Marksheet - Diploma (built-in design)', docType: 'marksheet', appliesTo: 'Levels: Diploma, Certificate, Degree' },
  { id: 'ttii-marksheet-pg-diploma', name: 'TTII Marksheet - PG Diploma (built-in design)', docType: 'marksheet', appliesTo: 'Level: PG Diploma' },
];

export function isDesignId(value: string): value is DesignId {
  return BUILT_IN.some((b) => b.id === value);
}

/** Never throws: a missing file just marks the entry unavailable. */
export async function listBuiltInTemplates(assets: CredentialDesignAssets): Promise<BuiltInTemplateView[]> {
  const fonts = await assets.fonts().catch(() => null);
  return Promise.all(BUILT_IN.map(async (b) => {
    const artwork = await assets.artwork(b.id).catch(() => null);
    return { ...b, builtIn: true as const, active: true as const, available: !!artwork && fontsCover(b.id, fonts), note: NOTE };
  }));
}

const SAMPLE_SUBJECTS: DesignInput['subjects'] = [
  { code: 'S1', title: 'Sample Subject One', credits: 4, maxMarks: 100, obtained: 82, grade: 'A', points: 8 },
  { code: 'S2', title: 'Sample Subject Two', credits: 4, maxMarks: 100, obtained: 74, grade: 'B+', points: 7 },
  { code: 'S3', title: 'Sample Subject Three', credits: 4, maxMarks: 100, obtained: 91, grade: 'O', points: 10 },
];

function sampleInput(design: DesignId): DesignInput {
  return {
    docType: design === 'ttii-certificate' || design === 'ttii-certificate-completion' ? 'certificate' : 'marksheet',
    documentNo: 'SAMPLE', issueDate: '01-01-2026', printedName: 'Sample Learner', enrolmentNo: 'SAMPLE',
    programme: 'Sample Programme', durationText: design === 'ttii-certificate-completion' ? '45 Days' : '6 Months', creditsTotal: 12, cgpa: '8.00', cgpaScale: 10, grade: 'A', examSession: '2026-01',
    parentName: 'Sample Parent', dateOfBirth: '01/01/2000', centreCode: 'SAMPLE', academicSession: '2026',
    subjects: SAMPLE_SUBJECTS.map((s) => ({ ...s })), qrPng: null, signature: null, signatoryDesignation: 'Sample Designation',
  };
}

/** A sample PDF of a built-in design with obviously fake data; null when the artwork or fonts are missing or unusable. */
export async function renderBuiltInSample(assets: CredentialDesignAssets, design: DesignId): Promise<Buffer | null> {
  const [artwork, fonts] = await Promise.all([assets.artwork(design).catch(() => null), assets.fonts().catch(() => null)]);
  if (!artwork || !fonts || !fontsCover(design, fonts)) return null;
  try {
    return await renderDesignedCredential(design, artwork, sampleInput(design), fonts, 'SAMPLE - TTII built-in design');
  } catch {
    return null;
  }
}
