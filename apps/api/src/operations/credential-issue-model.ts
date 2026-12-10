import type { DesignId } from '../integrations/credential-design-pdf.js';
import { randomInt } from 'node:crypto';

import type { SubjectRow } from './credential-eligibility-model.js';
import type { DocType, DocumentStatus } from './credential-types.js';

// Credential Manager — identifiers, snapshot, public projection and scan-alert rules (spec §4, §6). Pure.

// ── Numbers and verification IDs ─────────────────────────────────────────────
export const DEFAULT_SERIES_PREFIX: Record<DocType, string> = {
  certificate: 'TTII-CERT',
  marksheet: 'TTII-MARK',
  provisional: 'TTII-PROV',
  transcript: 'TTII-TRANS',
};

/** PREFIX-YYYY-NNNN (Naji 2026-12-09: '-' instead of '/'; a '/' typed in the prefix prints as '-' too). */
export function formatDocumentNo(prefix: string, year: number, next: number, padding: number): string {
  const head = (prefix.trim() || 'TTII-DOC').replace(/\//g, '-');
  return `${head}-${year}-${String(next).padStart(Math.min(Math.max(padding, 1), 12), '0')}`;
}

/** Correction number: the base number without any -R<n> suffix, plus -R<previous version>. */
export function correctionDocumentNo(documentNo: string, previousVersion: number): string {
  return `${documentNo.replace(/-R\d+$/, '')}-R${previousVersion}`;
}

/** Unambiguous uppercase alphabet: no 0, O, 1, I (and no L, to be safe on paper). */
export const VERIFICATION_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** TTII-XXXX-XXXX-XXXX (12 random characters). */
export function newVerificationId(random: (max: number) => number = randomInt): string {
  const chars = Array.from({ length: 12 }, () => VERIFICATION_ALPHABET[random(VERIFICATION_ALPHABET.length)] ?? 'A');
  return `TTII-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8).join('')}`;
}

/** Case-insensitive lookup form: trimmed, uppercased, at most 80 chars; a bare 16-char code gains its dashes. */
export function normaliseVerificationId(raw: string): string {
  const upper = raw.trim().toUpperCase().slice(0, 80);
  const bare = upper.replace(/[\s-]/g, '');
  if (/^TTII[A-Z0-9]{12}$/.test(bare)) return `TTII-${bare.slice(4, 8)}-${bare.slice(8, 12)}-${bare.slice(12)}`;
  return upper;
}

export const publicUrl = (verificationId: string, origin = 'https://learn.teachersindia.in'): string =>
  `${origin.replace(/\/+$/, '')}/v/${encodeURIComponent(verificationId)}`;

/** "••••1101" — the last four characters of the enrolment number. */
export const maskEnrolment = (enrolmentNo: string): string => `••••${enrolmentNo.slice(-4)}`;

// ── Snapshot (immutable) ─────────────────────────────────────────────────────
export interface CredentialSnapshot {
  learner: string;
  printedName: string;
  enrolmentNo: string;
  programme: string;
  batch: string;
  centre: string;
  level: string;
  durationText: string;
  creditsTotal: number | null;
  cgpa: string;
  grade: string;
  result: string;
  examSession: string;
  completionDate: string;
  subjects: SubjectRow[];
  gradingName: string;
  ruleVersion: number | null;
  template: { id: number | null; name: string; version: number | null; docType: string };
  signatoryIds: number[];
  /** Frozen at issue so a re-render (Regenerate, duplicate copy) matches the original. */
  layout?: {
    fields: string[];
    backgroundKey: string | null;
    signatories: Array<{ name: string; designation: string; signatureKey: string | null }>;
    /** TTII's Illustrator design (2026-11-20); null/absent = the built-in layout. */
    design?: DesignId | null;
  };
  /** Marksheet details of the TTII design (2026-11-20); absent on older snapshots. */
  parentName?: string;
  dateOfBirth?: string;
  centreCode?: string;
  academicSession?: string;
  cgpaScale?: number;
  issueDate: string;
  generatedAt: string;
}

export function parseSnapshot(raw: string): CredentialSnapshot | null {
  try {
    const v = JSON.parse(raw) as CredentialSnapshot;
    return v && typeof v === 'object' ? v : null;
  } catch { return null; }
}

// ── Public projection (spec §1.8, §4.3) ──────────────────────────────────────
export type PublicStatus = DocumentStatus | 'not_found';

export interface PublicResult {
  verificationId: string;
  status: PublicStatus;
  learner?: string;
  programme?: string;
  /** Revoked: the revocation date (DD-MM-YYYY source YYYY-MM-DD). */
  revokedAt?: string;
  /** Superseded: the newer version's verification ID, number and issue date (YYYY-MM-DD). */
  replacedBy?: string;
  replacedByDocumentNo?: string | null;
  replacedOn?: string | null;
  /** Valid: 'completion' for the Certificate of Completion of a Certificate-level course (no grades). */
  kind?: 'graded' | 'completion';
  cgpaScale?: number | null;
  /** The grade's description from the grading scheme ("Outstanding"); null when the scheme has none. */
  gradeLabel?: string | null;
  durationText?: string;
  learningHours?: number | null;
  completionDate?: string | null;
  enrolment?: string;
  docType?: string;
  docTypeLabel?: string;
  documentNo?: string;
  issueDate?: string;
  credits?: number | null;
  cgpa?: string;
  grade?: string;
  examSession?: string;
  subjects?: SubjectRow[];
  result?: string;
  /** The matching Certificate/Marksheet of the same enrolment (valid only). */
  related?: { verificationId: string; docType: string; docTypeLabel: string };
  issuedBy?: string;
}

export interface PublicDocInput {
  verificationId: string;
  status: string;
  docType: string;
  documentNo: string;
  issueDate: string;
  revokedAt: string;
  replacedByVerificationId: string;
  replacedByDocumentNo?: string;
  replacedOn?: string;
  snapshot: CredentialSnapshot;
  /** Read at lookup: the overall grade's description and the course's learning hours. */
  gradeLabel?: string | null;
  learningHours?: number | null;
}

/** A certificate of a Certificate-level course is the Certificate of Completion (no grades). */
export function isCompletionCertificate(docType: string, level: string): boolean {
  return docType === 'certificate' && level.trim().toLowerCase() === 'certificate';
}

const DOC_LABELS: Record<string, string> = { certificate: 'Certificate', marksheet: 'Marksheet', provisional: 'Provisional Certificate', transcript: 'Consolidated Transcript' };

/**
 * Only what may be public. Never phone, email, DOB, address, the full enrolment number,
 * the issuing user, reasons or the raw snapshot. Revoked pages carry no marks.
 */
export function publicProjection(doc: PublicDocInput): PublicResult {
  const completion = isCompletionCertificate(doc.docType, doc.snapshot.level ?? '');
  const docTypeLabel = completion ? 'Certificate of completion' : (DOC_LABELS[doc.docType] ?? doc.docType);
  const base = { verificationId: doc.verificationId, learner: doc.snapshot.printedName || doc.snapshot.learner, programme: doc.snapshot.programme };
  // Revoked and superseded pages carry the document reference but never marks.
  const reference = { docType: doc.docType, docTypeLabel, documentNo: doc.documentNo, issueDate: doc.issueDate };
  if (doc.status === 'revoked') return { ...base, ...reference, status: 'revoked', revokedAt: doc.revokedAt };
  if (doc.status === 'superseded') {
    return {
      ...base, ...reference, status: 'superseded',
      ...(doc.replacedByVerificationId ? { replacedBy: doc.replacedByVerificationId } : {}),
      replacedByDocumentNo: doc.replacedByDocumentNo || null,
      replacedOn: doc.replacedOn || null,
    };
  }
  if (completion) {
    return {
      ...base, ...reference, status: 'valid', kind: 'completion',
      enrolment: maskEnrolment(doc.snapshot.enrolmentNo),
      durationText: doc.snapshot.durationText ?? '',
      learningHours: doc.learningHours ?? null,
      completionDate: doc.snapshot.completionDate || null,
      issuedBy: 'TTII',
    };
  }
  const credits = doc.snapshot.subjects.length > 0 && doc.snapshot.subjects.every((s) => s.credits !== null)
    ? doc.snapshot.subjects.reduce((sum, s) => sum + (s.credits ?? 0), 0)
    : doc.snapshot.creditsTotal;
  return {
    ...base,
    status: 'valid',
    kind: 'graded',
    enrolment: maskEnrolment(doc.snapshot.enrolmentNo),
    ...reference,
    credits,
    cgpa: doc.snapshot.cgpa,
    cgpaScale: doc.snapshot.cgpaScale ?? null,
    grade: doc.snapshot.grade,
    gradeLabel: doc.gradeLabel ?? null,
    examSession: doc.snapshot.examSession,
    result: doc.snapshot.result,
    issuedBy: 'TTII',
    ...(doc.docType === 'marksheet' ? { subjects: doc.snapshot.subjects } : {}),
  };
}

// ── Scans and alerts (spec §6.1-6.2) ─────────────────────────────────────────
export type ScanStatus = DocumentStatus | 'not_found';

/** Letters/digits words of a name, upper case: "Suzmin  Fathima." -> ["SUZMIN", "FATHIMA"]. */
function nameWords(value: string): string[] {
  return value.toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length >= 2);
}

/**
 * A typed verification ID must come with one word of the learner's name (Naji 2026-12-10):
 * true when any word of `typed` (2+ letters) is a word of the printed or legal name.
 */
export function nameWordMatches(typed: string, names: readonly string[]): boolean {
  const known = new Set(names.flatMap(nameWords));
  return nameWords(typed).some((w) => known.has(w));
}

export function deviceClass(userAgent: string): string {
  if (!userAgent.trim()) return 'Unknown';
  if (/android/i.test(userAgent)) return 'Android';
  if (/iphone|ipad|ipod/i.test(userAgent)) return 'iPhone / iPad';
  return 'Desktop';
}

export interface ScanLite {
  id: number;
  at: Date;
  documentId: number | null;
  status: ScanStatus;
  country: string | null;
  ip: string | null;
}

export interface AlertCandidate {
  key: string;
  type: 'revoked_scan' | 'superseded_scan' | 'multiple_countries' | 'not_found_attempts';
  details: string;
}

export const NOT_FOUND_ALERT_THRESHOLD = 20;
export const COUNTRY_ALERT_MIN = 3;
const WEEK_MS = 7 * 86_400_000;
const utcDay = (d: Date): string => d.toISOString().slice(0, 10);

/** Alerts raised by `scan`, given every scan seen so far (the new one included). New alerts dedupe on `key`. */
export function alertCandidates(scan: ScanLite, history: readonly ScanLite[], verificationId: string): AlertCandidate[] {
  const out: AlertCandidate[] = [];
  if (scan.status === 'revoked' || scan.status === 'superseded') {
    out.push({ key: `status:${scan.documentId ?? scan.id}:${utcDay(scan.at)}`, type: scan.status === 'revoked' ? 'revoked_scan' : 'superseded_scan', details: `${verificationId} showed ${scan.status === 'revoked' ? 'Revoked' : 'Superseded'}.` });
  }
  if (scan.documentId !== null) {
    const countries = [...new Set(history
      .filter((s) => s.documentId === scan.documentId && s.at.getTime() <= scan.at.getTime() && s.at.getTime() >= scan.at.getTime() - WEEK_MS)
      .map((s) => s.country ?? 'Unknown')
      .filter((c) => c !== 'Unknown'))];
    if (countries.length >= COUNTRY_ALERT_MIN) {
      out.push({ key: `countries:${scan.documentId}:${utcDay(scan.at)}`, type: 'multiple_countries', details: `${verificationId}: ${countries.length} countries within 7 days (${countries.join(', ')}).` });
    }
  }
  if (scan.status === 'not_found' && scan.ip) {
    const day = utcDay(scan.at);
    const count = history.filter((s) => s.status === 'not_found' && s.ip === scan.ip && utcDay(s.at) === day && s.at.getTime() <= scan.at.getTime()).length;
    if (count > NOT_FOUND_ALERT_THRESHOLD) {
      out.push({ key: `notfound:${scan.ip}:${day}`, type: 'not_found_attempts', details: `${count} not-found attempts from the same IP in one UTC day.` });
    }
  }
  return out;
}

// ── Version actions (spec §2.12, §4.2) ───────────────────────────────────────
export type VersionAction = 'duplicate' | 'print' | 'correction' | 'revoke' | 'restore' | 'resend';

/** The refusal for an action on a version in `status`, or null when allowed. */
export function actionRefusal(action: VersionAction, status: string, reason: string, extra: { correctedName?: string } = {}): string | null {
  if (action !== 'print' && action !== 'resend' && !reason.trim()) return 'A reason is required.';
  if (action === 'correction' && !(extra.correctedName ?? '').trim()) return 'Enter the corrected learner name.';
  if (action === 'restore') return status === 'revoked' ? null : 'Only a revoked document can be restored.';
  if (status === 'superseded') return 'This version has been replaced; use the newer version.';
  if (status !== 'valid') return 'Only a valid document can be used for this action.';
  return null;
}

/** Document types that can be issued today (not the consolidated transcript). */
export function isIssuableType(t: string): t is Exclude<DocType, 'transcript'> {
  return t === 'certificate' || t === 'marksheet' || t === 'provisional';
}
