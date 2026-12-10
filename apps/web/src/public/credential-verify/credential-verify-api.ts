// Public credential verification calls (/api/credentials/public/verify).
// No login. HTTP 429 = rate limited; refusals come back as HTTP 200 with status 0 and a message.

const API_BASE = '/api';
const MANUAL_LOOKUP_KEY = 'credential-manual-lookup';

export type VerifyStatus = 'valid' | 'revoked' | 'superseded' | 'not_found';

export interface VerifySubject {
  code: string;
  title: string;
  credits: number | null;
  internal: number | null;
  theory: number | null;
  practical: number | null;
  total: number | null;
  points: number | null;
  grade: string | null;
  result: string | null;
}

export interface VerifyResult {
  verificationId: string;
  status: VerifyStatus;
  learner: string;
  programme: string;
  kind: 'graded' | 'completion' | null;
  enrolment: string;
  docType: string;
  docTypeLabel: string;
  documentNo: string;
  issueDate: string | null;
  credits: number | null;
  cgpa: string | null;
  cgpaScale: number | null;
  grade: string | null;
  gradeLabel: string | null;
  examSession: string | null;
  result: string | null;
  subjects: VerifySubject[] | null;
  durationText: string | null;
  learningHours: number | null;
  completionDate: string | null;
  related: { verificationId: string; docType: string; docTypeLabel: string } | null;
  issuedBy: string;
  replacedBy: string | null;
  replacedByDocumentNo: string | null;
  replacedOn: string | null;
  revokedAt: string | null;
}

/** HTTP 429 from the lookup endpoint. */
export class RateLimitedError extends Error {
  constructor() {
    super('Too many checks in a short time.');
    this.name = 'RateLimitedError';
  }
}

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const strOrNull = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const numOrNull = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

function toSubject(raw: unknown): VerifySubject {
  const r = rec(raw);
  return {
    code: str(r.code), title: str(r.title), credits: numOrNull(r.credits), internal: numOrNull(r.internal),
    theory: numOrNull(r.theory), practical: numOrNull(r.practical), total: numOrNull(r.total),
    points: numOrNull(r.points), grade: strOrNull(r.grade), result: strOrNull(r.result),
  };
}

export function toResult(data: Record<string, unknown>): VerifyResult {
  const status = data.status;
  const related = rec(data.related);
  return {
    verificationId: str(data.verificationId),
    status: status === 'valid' || status === 'revoked' || status === 'superseded' ? status : 'not_found',
    learner: str(data.learner),
    programme: str(data.programme),
    kind: data.kind === 'completion' ? 'completion' : data.kind === 'graded' ? 'graded' : null,
    enrolment: str(data.enrolment),
    docType: str(data.docType),
    docTypeLabel: str(data.docTypeLabel),
    documentNo: str(data.documentNo),
    issueDate: strOrNull(data.issueDate),
    credits: numOrNull(data.credits),
    cgpa: strOrNull(data.cgpa),
    cgpaScale: numOrNull(data.cgpaScale),
    grade: strOrNull(data.grade),
    gradeLabel: strOrNull(data.gradeLabel),
    examSession: strOrNull(data.examSession),
    result: strOrNull(data.result),
    subjects: Array.isArray(data.subjects) ? data.subjects.map(toSubject) : null,
    durationText: strOrNull(data.durationText),
    learningHours: numOrNull(data.learningHours),
    completionDate: strOrNull(data.completionDate),
    related: str(related.verificationId)
      ? { verificationId: str(related.verificationId), docType: str(related.docType), docTypeLabel: str(related.docTypeLabel) }
      : null,
    issuedBy: str(data.issuedBy),
    replacedBy: strOrNull(data.replacedBy),
    replacedByDocumentNo: strOrNull(data.replacedByDocumentNo),
    replacedOn: strOrNull(data.replacedOn),
    revokedAt: strOrNull(data.revokedAt),
  };
}

export async function verifyCredential(
  id: string, method: 'qr' | 'manual', signal?: AbortSignal, name?: string,
): Promise<VerifyResult> {
  const params = new URLSearchParams({ id, method });
  if (method === 'manual' && name) params.set('name', name);
  const res = await fetch(`${API_BASE}/credentials/public/verify?${params.toString()}`, signal ? { signal } : {});
  if (res.status === 429) throw new RateLimitedError();
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) throw new Error(`Something went wrong (${res.status}). Please try again.`);
  const body = rec(await res.json());
  if (body.status !== 1) throw new Error(str(body.message) || 'The credential could not be verified.');
  return toResult(rec(body.data));
}

interface ManualLookup { id: string; name: string }

/** Recorded once per manual submit: the /v/<id> mount that follows sends method=manual with the name. */
export function markManualLookup(id: string, name = ''): void {
  try {
    sessionStorage.setItem(MANUAL_LOOKUP_KEY, JSON.stringify({ id: id.toUpperCase(), name }));
  } catch {
    // storage unavailable: the lookup is simply recorded as QR
  }
}

export function consumeManualLookup(id: string): ManualLookup | null {
  try {
    const raw = sessionStorage.getItem(MANUAL_LOOKUP_KEY);
    sessionStorage.removeItem(MANUAL_LOOKUP_KEY);
    if (!raw) return null;
    const parsed = rec(JSON.parse(raw));
    return str(parsed.id) === id.toUpperCase() ? { id: str(parsed.id), name: str(parsed.name) } : null;
  } catch {
    return null;
  }
}

let prefillId = '';
/** Carries the ID from the not-found screen to the manual form (in-memory; cleared on submit). */
export function setPrefill(id: string): void {
  prefillId = id;
}
export function takePrefill(): string {
  return prefillId;
}
