import { describe, expect, test } from 'vitest';

import type { PrismaClient } from '@prisma/client';

import {
  bandsOverlap, isValidTrackingUrl, parseCourierInput, parseDeliverySettings, parseGradingInput, parseSeriesInput,
  parseSignatoryInput, parseTemplateInput, presetComponents,
} from '../../src/operations/credential-settings-model.js';
import { CredentialSettingsService } from '../../src/operations/credential-settings-service.js';
import { NOT_SET_UP_MESSAGE } from '../../src/operations/credential-types.js';

// Credential settings (spec 1.7 / 1.12): validation, versioning, audit, offering upsert.

const missingTable = Object.assign(new Error('The table `credential_config` does not exist'), { code: 'P2021' });

interface Cfg { id: number; category: string; name: string; offering_id: number | null; version: number; effective_from: Date | null; is_active: boolean; data: string | null; deleted_at: Date | null; updated_at: Date | null; created_at: Date | null }

type DocWhere = { document_no?: string | { startsWith: string }; doc_type?: string; snapshot?: { contains: string }; OR?: DocWhere[] };
function docMatches(d: { document_no: string; doc_type?: string; snapshot?: string }, w: DocWhere): boolean {
  if (w.OR && !w.OR.some((alt) => docMatches(d, alt))) return false;
  if (w.doc_type !== undefined && (d.doc_type ?? 'certificate') !== w.doc_type) return false;
  if (typeof w.document_no === 'string' && d.document_no !== w.document_no) return false;
  if (typeof w.document_no === 'object' && !d.document_no.startsWith(w.document_no.startsWith)) return false;
  if (w.snapshot && !(d.snapshot ?? '').includes(w.snapshot.contains)) return false;
  return true;
}

function world(opts: { courses?: number[]; offeringCourse?: Record<number, number>; missing?: boolean; docs?: Array<{ offering_id: number; document_no: string; doc_type?: string; snapshot?: string }>; holds?: Array<{ reason: string }> } = {}) {
  const cfg: Cfg[] = [];
  const audit: Array<{ action: string; entity: string; entity_id: number | null; before_json: string | null; after_json: string | null; actor_user_id: number | null }> = [];
  const series: Array<{ id: number; doc_type: string; prefix: string; year: number; padding: number; next_number: number; reset_yearly: boolean }> = [];
  const offeringSettings = new Map<number, { offering_id: number; issued_by_ttii: boolean; default_delivery_mode: string; level: string | null }>();
  const ttiiCourses = opts.courses ?? [1];
  let seq = 0;
  const gate = () => { if (opts.missing) throw missingTable; };
  const matches = (row: Cfg, where: Record<string, unknown> = {}) => Object.entries(where).every(([k, v]) => {
    if (k === 'deleted_at') return v === null ? row.deleted_at === null : true;
    return (row as unknown as Record<string, unknown>)[k] === v;
  });
  const prisma = {
    credential_config: {
      findMany: (a: { where?: Record<string, unknown> } = {}) => { gate(); return Promise.resolve(cfg.filter((r) => matches(r, a.where))); },
      findFirst: (a: { where?: Record<string, unknown> } = {}) => { gate(); return Promise.resolve(cfg.find((r) => matches(r, a.where)) ?? null); },
      create: (a: { data: Partial<Cfg> }) => {
        gate();
        const row: Cfg = { id: ++seq, category: '', name: '', offering_id: null, version: 1, effective_from: null, is_active: true, data: null, deleted_at: null, updated_at: null, created_at: null, ...a.data } as Cfg;
        cfg.push(row);
        return Promise.resolve(row);
      },
      update: (a: { where: { id: number }; data: Partial<Cfg> }) => {
        gate();
        const row = cfg.find((r) => r.id === a.where.id) as Cfg;
        Object.assign(row, a.data);
        return Promise.resolve(row);
      },
    },
    credential_settings_audit: { create: (a: { data: (typeof audit)[number] }) => { gate(); audit.push(a.data); return Promise.resolve(a.data); } },
    credential_offering_settings: {
      findMany: (a: { where?: { issued_by_ttii?: boolean } } = {}) => { gate(); return Promise.resolve([...offeringSettings.values()].filter((r) => a.where?.issued_by_ttii === undefined || r.issued_by_ttii === a.where.issued_by_ttii)); },
      findUnique: (a: { where: { offering_id: number } }) => { gate(); return Promise.resolve(offeringSettings.get(a.where.offering_id) ?? null); },
      upsert: (a: { where: { offering_id: number }; create: Record<string, unknown>; update: Record<string, unknown> }) => {
        gate();
        const prev = offeringSettings.get(a.where.offering_id);
        const next = { ...(prev ?? {}), ...(prev ? a.update : a.create) } as { offering_id: number; issued_by_ttii: boolean; default_delivery_mode: string; level: string | null };
        offeringSettings.set(a.where.offering_id, next);
        return Promise.resolve(next);
      },
    },
    offerings: {
      findFirst: (a: { where: { id: number } }) => Promise.resolve(a.where.id < 100 ? { id: a.where.id } : null),
      findMany: (a: { where: { id: { in: number[] } } }) => Promise.resolve(a.where.id.in.filter((id) => opts.offeringCourse?.[id] !== undefined).map((id) => ({ id, course_id: opts.offeringCourse?.[id] }))),
    },
    // TTII scope: a TTII partner whose combinations cover `ttiiCourses`.
    certification_partners: { findMany: () => Promise.resolve([{ id: 1, partner_code: 'ttii' }, { id: 2, partner_code: 'MSU' }]) },
    certificate_combination_partners: { findMany: () => Promise.resolve(ttiiCourses.map((c) => ({ combination_id: 100 + c }))) },
    certificate_combinations: { findMany: () => Promise.resolve(ttiiCourses.map((c) => ({ id: 100 + c, course_id: c }))) },
    course: { findMany: (a: { where: { id: { in: number[] } } }) => Promise.resolve(a.where.id.in.map((id) => ({ id, title: id === 2 ? 'PG Diploma in Montessori' : `Course ${id}` }))) },
    credential_documents: {
      count: (a: { where: { offering_id: number } }) => Promise.resolve((opts.docs ?? []).filter((d) => d.offering_id === a.where.offering_id).length),
      findFirst: (a: { where: DocWhere }) => Promise.resolve((opts.docs ?? []).find((d) => docMatches(d, a.where)) ? { id: 1 } : null),
      findMany: (a: { where?: DocWhere; distinct?: string[] }) => {
        const rows = (opts.docs ?? []).filter((d) => docMatches(d, a.where ?? {})).map((d) => ({ doc_type: d.doc_type ?? 'certificate', document_no: d.document_no }));
        return Promise.resolve(a.distinct ? rows.filter((r, i) => rows.findIndex((x) => x.doc_type === r.doc_type) === i) : rows);
      },
    },
    credential_holds: { findFirst: (a: { where: { reason: string } }) => Promise.resolve((opts.holds ?? []).find((h) => h.reason === a.where.reason) ? { id: 1 } : null) },
    credential_number_series: {
      findMany: () => { gate(); return Promise.resolve(series); },
      findUnique: (a: { where: { id?: number; doc_type?: string } }) => { gate(); return Promise.resolve(series.find((s) => (a.where.id !== undefined ? s.id === a.where.id : s.doc_type === a.where.doc_type)) ?? null); },
      create: (a: { data: Record<string, unknown> }) => { const row = { id: ++seq, ...a.data } as (typeof series)[number]; series.push(row); return Promise.resolve(row); },
      update: (a: { where: { id: number }; data: Record<string, unknown> }) => { const row = series.find((s) => s.id === a.where.id) as (typeof series)[number]; Object.assign(row, a.data); return Promise.resolve(row); },
      delete: (a: { where: { id: number } }) => { series.splice(series.findIndex((s) => s.id === a.where.id), 1); return Promise.resolve({}); },
    },
  } as unknown as PrismaClient;
  return { service: new CredentialSettingsService(prisma), cfg, audit, series, offeringSettings };
}

const ruleBody = (over: Record<string, unknown> = {}) => ({
  course_id: 1, effective_from: '2026-11-12', active: true,
  data: { ruleType: 'Assignment only', reattempt: 'Best', autoIssue: false, components: presetComponents('Assignment only') },
  ...over,
});

describe('completion rules: versioning and audit', () => {
  test('create writes version 1 and a Create audit; an active rule cannot be deleted', async () => {
    const w = world();
    const saved = await w.service.save(7, 'rule', ruleBody());
    expect(saved).toMatchObject({ status: 1, data: { id: 1 } });
    expect(w.cfg[0]).toMatchObject({ version: 1, offering_id: null });
    expect(JSON.parse(w.cfg[0]?.data ?? '{}')).toMatchObject({ courseId: 1 });
    expect(w.audit).toHaveLength(1);
    expect(w.audit[0]).toMatchObject({ action: 'Create', entity: 'Completion Rule', actor_user_id: 7, before_json: null });
    expect(await w.service.remove(7, 'rule', 1)).toEqual({ status: 0, message: 'Active rule versions must be retained.' });
    expect(w.cfg[0]?.deleted_at).toBeNull();
  });

  test('editing an active rule needs a later effective date and creates version 2, keeping the original', async () => {
    const w = world();
    await w.service.save(7, 'rule', ruleBody());
    const same = await w.service.save(7, 'rule', ruleBody({ id: 1 }));
    expect(same).toEqual({ status: 0, message: 'A new rule version needs a later effective-from date.' });
    const next = await w.service.save(7, 'rule', ruleBody({ id: 1, effective_from: '2026-12-01' }));
    expect(next).toMatchObject({ status: 1, message: 'New rule version saved', data: { id: 2 } });
    expect(w.cfg.map((r) => r.version)).toEqual([1, 2]);
    expect(w.cfg[0]?.effective_from?.toISOString().slice(0, 10)).toBe('2026-11-12');
    expect(w.audit.at(-1)).toMatchObject({ action: 'Create version', entity_id: 2 });
    expect(JSON.parse(w.audit.at(-1)?.before_json ?? '{}')).toMatchObject({ id: 1, version: 1 });
  });

  test('an inactive rule is overwritten in place and can then be deleted (audited)', async () => {
    const w = world();
    await w.service.save(7, 'rule', ruleBody({ active: false }));
    const edited = await w.service.save(7, 'rule', ruleBody({ id: 1, active: false, effective_from: '2026-11-01' }));
    expect(edited.status).toBe(1);
    expect(w.cfg).toHaveLength(1);
    expect(w.audit.at(-1)?.action).toBe('Edit');
    expect((await w.service.remove(7, 'rule', 1)).status).toBe(1);
    expect(w.audit.at(-1)).toMatchObject({ action: 'Delete', after_json: null });
    expect((await w.service.list('rule')).rows).toEqual([]);
  });

  test('refusals: non-TTII course, no course, no components, bad percentages', async () => {
    const w = world();
    expect((await w.service.save(7, 'rule', ruleBody({ course_id: 2 }))).message).toBe('Choose a TTII course (its certificate combination must include TTII).');
    expect((await w.service.save(7, 'rule', ruleBody({ course_id: undefined }))).message).toBe('Select a TTII course.');
    expect((await w.service.save(7, 'rule', ruleBody({ data: { components: [] } }))).message).toBe('Add at least one completion component.');
    const bad = { components: [{ componentType: 'Exams', minimum: 120 }] };
    expect((await w.service.save(7, 'rule', ruleBody({ data: bad }))).message).toBe('Minimum percentages must be 0–100 and assignment counts must be positive whole numbers.');
    const count = { components: [{ componentType: 'Assignments', coverage: 'Count', count: 0, minimum: 40 }] };
    expect((await w.service.save(7, 'rule', ruleBody({ data: count }))).status).toBe(0);
    expect(w.audit).toHaveLength(0);
  });

  test('the list hides rules and course templates of non-TTII courses, keeps level templates, maps legacy offering rows to their course', async () => {
    const w = world({ courses: [1], offeringCourse: { 5: 1, 6: 9 } });
    await w.service.save(7, 'rule', ruleBody());
    const tpl = { name: 'Level cert', effective_from: '2026-11-12', data: { docType: 'certificate', level: 'Diploma', fields: ['Learner name'] } };
    await w.service.save(7, 'template', tpl);
    // Legacy rows bound to an offering: course 1 (TTII) is shown, course 9 (not TTII) is hidden.
    w.cfg.push({ id: 90, category: 'rule', name: '', offering_id: 5, version: 1, effective_from: null, is_active: true, data: '{}', deleted_at: null, updated_at: null, created_at: null });
    w.cfg.push({ id: 91, category: 'rule', name: '', offering_id: 6, version: 1, effective_from: null, is_active: true, data: '{}', deleted_at: null, updated_at: null, created_at: null });
    // A rule whose course stopped being TTII.
    w.cfg.push({ id: 92, category: 'rule', name: '', offering_id: null, version: 1, effective_from: null, is_active: true, data: JSON.stringify({ courseId: 4 }), deleted_at: null, updated_at: null, created_at: null });
    const rules = (await w.service.list('rule')).rows;
    expect(rules.map((r) => [r.id, r.courseId])).toEqual([[1, 1], [90, 1]]);
    expect((await w.service.list('template')).rows).toHaveLength(1);
  });

  test('rule versions count per course, not across courses', async () => {
    const w = world({ courses: [1, 2] });
    await w.service.save(7, 'rule', ruleBody());
    await w.service.save(7, 'rule', ruleBody({ course_id: 2 }));
    expect(w.cfg.map((r) => r.version)).toEqual([1, 1]);
    await w.service.save(7, 'rule', ruleBody({ id: 1, effective_from: '2026-12-01' }));
    expect(w.cfg.map((r) => r.version)).toEqual([1, 1, 2]);
  });

  test('options() returns the TTII courses with a level derived from the title', async () => {
    const w = world({ courses: [1, 2] });
    const out = await w.service.options();
    expect(out.courses).toEqual([{ id: 2, title: 'PG Diploma in Montessori', level: 'PG Diploma' }, { id: 1, title: 'Course 1', level: 'Certificate' }].sort((x, y) => x.title.localeCompare(y.title)));
  });
});

describe('templates: versioning by name, validation', () => {
  const body = (over: Record<string, unknown> = {}) => ({
    name: 'Standard certificate', effective_from: '2026-11-12', active: true,
    data: { docType: 'certificate', level: 'Diploma', fields: ['Learner name', 'QR'], signatoryIds: [], backContent: 'Terms' }, ...over,
  });

  test('editing an active template creates version max(name)+1 with no date rule', async () => {
    const w = world();
    await w.service.save(1, 'template', body());
    const v2 = await w.service.save(1, 'template', body({ id: 1 }));
    expect(v2).toMatchObject({ status: 1, data: { id: 2 } });
    expect(w.cfg.map((r) => r.version)).toEqual([1, 2]);
    expect(w.audit.at(-1)?.action).toBe('Create version');
    const other = await w.service.save(1, 'template', body({ name: 'Other' }));
    expect(w.cfg[other.data!.id - 1]?.version).toBe(1);
  });

  test('validation messages', () => {
    expect(parseTemplateInput(body({ data: { docType: 'certificate', level: 'Diploma', fields: [] } }))).toEqual({ ok: false, message: 'Select at least one field to print.' });
    expect(parseTemplateInput(body({ data: { docType: 'certificate', fields: ['QR'] } }))).toEqual({ ok: false, message: 'Apply the template to a course or a level.' });
    expect(parseTemplateInput(body({ data: { docType: 'certificate', level: 'Diploma', fields: ['QR'], backgroundKey: 'https://evil/x.png' } })).ok).toBe(false);
    const course = parseTemplateInput(body({ course_id: 3, data: { docType: 'marksheet', level: 'Diploma', fields: ['QR'] } }));
    expect(course.ok && course.value.data.level).toBeNull();
  });

  test('a course-bound template must be a TTII course and keeps the course in data', async () => {
    const w = world({ courses: [1] });
    const res = await w.service.save(1, 'template', body({ course_id: 5, data: { docType: 'certificate', fields: ['QR'] } }));
    expect(res.message).toBe('Choose a TTII course (its certificate combination must include TTII).');
    const ok = await w.service.save(1, 'template', body({ course_id: 1, data: { docType: 'certificate', fields: ['QR'] } }));
    expect(ok.status).toBe(1);
    expect(JSON.parse(w.cfg[0]?.data ?? '{}')).toMatchObject({ courseId: 1, level: null });
  });
});

describe('number series, signatories, grading, hold reasons, couriers', () => {
  test('one series per document type; example is PREFIX-YYYY-padded (Naji 2026-12-09: dashes)', async () => {
    const w = world();
    const first = await w.service.saveSeries(1, { doc_type: 'certificate', prefix: 'TTII/CERT', year: 2026, padding: 6, next_number: 12, reset_yearly: true });
    expect(first.status).toBe(1);
    expect((await w.service.listSeries()).rows[0]?.example).toBe('TTII-CERT-2026-000012');
    const dup = await w.service.saveSeries(1, { doc_type: 'certificate', prefix: 'X', year: 2026, padding: 6, next_number: 1 });
    expect(dup).toEqual({ status: 0, message: 'A number series already exists for this document type.' });
    const edit = await w.service.saveSeries(1, { id: first.data!.id, doc_type: 'certificate', prefix: 'TTII/C2', year: 2026, padding: 4, next_number: 1 });
    expect(edit.status).toBe(1);
    expect(w.audit.map((a) => a.action)).toEqual(['Create', 'Edit']);
    expect(parseSeriesInput({ doc_type: 'certificate', prefix: 'A', year: 1999, padding: 6, next_number: 1 }).ok).toBe(false);
    expect(parseSeriesInput({ doc_type: 'certificate', prefix: 'A', year: 2026, padding: 13, next_number: 1 }).ok).toBe(false);
    expect((await w.service.remove(1, 'number_series', first.data!.id)).status).toBe(1);
  });

  test('refuses a next number that has already been issued (would block every issue with a unique clash)', async () => {
    const w = world({ docs: [{ offering_id: 1, document_no: 'TTII/CERT/2026/000005' }] });
    const clash = await w.service.saveSeries(1, { doc_type: 'certificate', prefix: 'TTII/CERT', year: 2026, padding: 6, next_number: 5 });
    expect(clash.status).toBe(0);
    expect(clash.message).toContain('Number 5 has already been issued for TTII-CERT-2026');
    expect((await w.service.saveSeries(1, { doc_type: 'certificate', prefix: 'TTII/CERT', year: 2026, padding: 6, next_number: 6 })).status).toBe(1);
  });

  test('new dashed numbers (TI-CER-2026-0003) count as issued too', async () => {
    const w = world({ docs: [{ offering_id: 1, document_no: 'TI-CER-2026-0003' }, { offering_id: 1, document_no: 'TI-CER-2026-0002-R1' }] });
    const below = await w.service.saveSeries(1, { doc_type: 'certificate', prefix: 'TI-CER', year: 2026, padding: 4, next_number: 3 });
    expect(below).toMatchObject({ status: 0, message: 'Number 3 has already been issued for TI-CER-2026. Set the next number above 3.' });
    expect((await w.service.saveSeries(1, { doc_type: 'certificate', prefix: 'TI-CER', year: 2026, padding: 4, next_number: 4 })).status).toBe(1);
  });

  test('signatory needs an image and valid-to not before valid-from', () => {
    const base = { name: 'Dr Rao', data: { designation: 'Director', validFrom: '2026-01-01', signatureKey: 'credentials/settings/signature-ab.png' } };
    expect(parseSignatoryInput(base).ok).toBe(true);
    expect(parseSignatoryInput({ ...base, data: { ...base.data, signatureKey: '' } })).toEqual({ ok: false, message: 'Upload a signature image.' });
    expect(parseSignatoryInput({ ...base, data: { ...base.data, validTo: '2025-12-31' } })).toEqual({ ok: false, message: 'Valid to must not be before valid from.' });
    expect(parseSignatoryInput({ name: '', data: base.data })).toEqual({ ok: false, message: 'Enter a name.' });
  });

  test('grading bands must fit the scale and not overlap', () => {
    const bands = [{ min: 90, max: 100, grade: 'O', points: 10 }, { min: 40, max: 89.99, grade: 'B', points: 6 }, { min: 0, max: 39.99, grade: 'F', points: 0 }];
    const body = (b: unknown[], over: Record<string, unknown> = {}) => ({ name: 'S', data: { scaleMax: 10, passMinimum: 40, bands: b, ...over } });
    expect(parseGradingInput(body(bands)).ok).toBe(true);
    expect(bandsOverlap(bands)).toBe(false);
    expect(parseGradingInput(body([...bands, { min: 85, max: 95, grade: 'X', points: 5 }]))).toEqual({ ok: false, message: 'Grade bands must not overlap.' });
    expect(parseGradingInput(body([{ min: 0, max: 100, grade: 'A', points: 11 }]))).toEqual({ ok: false, message: 'Check each band, grade and grade point against the scale.' });
    expect(parseGradingInput(body([{ min: 50, max: 40, grade: 'A', points: 1 }])).ok).toBe(false);
  });

  test('courier tracking URL must be https with {AWB}', () => {
    expect(isValidTrackingUrl('https://track.example.com/t?awb={AWB}')).toBe(true);
    expect(isValidTrackingUrl('http://track.example.com/{AWB}')).toBe(false);
    expect(isValidTrackingUrl('https://track.example.com/')).toBe(false);
    expect(isValidTrackingUrl('javascript:alert({AWB})')).toBe(false);
    expect(parseCourierInput({ name: 'DTDC', data: { trackingUrlPattern: 'ftp://x/{AWB}' } })).toEqual({ ok: false, message: 'Use an HTTPS tracking URL containing {AWB}.' });
  });

  test('a number series can never be set at or below the last number issued, nor deleted once used', async () => {
    const w = world({ docs: [{ offering_id: 1, document_no: 'TTII/CERT/2026/000020' }, { offering_id: 1, document_no: 'TTII/CERT/2026/000007-R1' }] });
    const below = await w.service.saveSeries(1, { doc_type: 'certificate', prefix: 'TTII/CERT', year: 2026, padding: 6, next_number: 15 });
    expect(below.status).toBe(0);
    expect(below.message).toBe('Number 20 has already been issued for TTII-CERT-2026. Set the next number above 20.');
    // another year is a different sequence
    const created = await w.service.saveSeries(1, { doc_type: 'certificate', prefix: 'TTII/CERT', year: 2027, padding: 6, next_number: 1 });
    expect(created.status).toBe(1);
    expect((await w.service.listSeries()).rows[0]?.inUse).toBe(true);
    const del = await w.service.remove(1, 'number_series', created.data!.id);
    expect(del).toEqual({ status: 0, message: 'This number series has been used by issued documents and cannot be deleted.' });
  });

  test('a used grading scheme or hold reason cannot be deleted (deactivate instead) and lists as in use', async () => {
    const w = world({
      docs: [{ offering_id: 1, document_no: 'D/1', snapshot: JSON.stringify({ academic: { x: 1, gradingName: 'Scheme A' } }) }],
      holds: [{ reason: 'Fee dues' }],
    });
    const used = await w.service.save(1, 'grading', { name: 'Scheme A', data: { scaleMax: 10, passMinimum: 40, bands: [{ min: 0, max: 100, grade: 'A', points: 10 }] } });
    expect(used.status).toBe(1);
    const hold = await w.service.save(1, 'hold_reason', { name: 'Fee dues' });
    const free = await w.service.save(1, 'hold_reason', { name: 'Other' });
    const refusal = await w.service.remove(1, 'grading', used.data!.id);
    expect(refusal.status).toBe(0);
    expect(refusal.message).toContain('Deactivate it instead');
    expect((await w.service.list('grading')).rows.find((r) => r.id === used.data!.id)?.inUse).toBe(true);
    expect((await w.service.remove(1, 'hold_reason', hold.data!.id)).message).toContain('Deactivate it instead');
    const rows = (await w.service.list('hold_reason')).rows;
    expect(rows.find((r) => r.id === hold.data!.id)?.inUse).toBe(true);
    expect(rows.find((r) => r.id === free.data!.id)?.inUse).toBe(false);
    expect((await w.service.remove(1, 'hold_reason', free.data!.id)).status).toBe(1);
  });

  test('hold reasons and couriers save, edit and soft-delete with audit', async () => {
    const w = world();
    const r = await w.service.save(3, 'hold_reason', { name: 'Fee dues' });
    await w.service.save(3, 'hold_reason', { id: r.data!.id, name: 'Fee dues pending', active: false });
    await w.service.remove(3, 'hold_reason', r.data!.id);
    expect(w.audit.map((a) => a.action)).toEqual(['Create', 'Edit', 'Delete']);
    expect((await w.service.save(3, 'hold_reason', { name: '  ' })).message).toBe('Enter a name.');
  });
});

describe('delivery settings', () => {
  test('days 1-365, centre overrides keep only valid modes; saved as the single delivery row', async () => {
    expect(parseDeliverySettings({ overdue_days: 0, ready_days: 3 }).ok).toBe(false);
    expect(parseDeliverySettings({ overdue_days: 10, ready_days: 366 }).ok).toBe(false);
    const parsed = parseDeliverySettings({ overdue_days: 10, ready_days: 3, centre_modes: { 5: 'via_centre', 6: 'carrier_pigeon', abc: 'digital' } });
    expect(parsed.ok && parsed.value.centreModes).toEqual({ 5: 'via_centre' });
    const w = world();
    expect((await w.service.getDelivery()).settings).toMatchObject({ overdueDays: 10, readyDays: 3 });
    await w.service.saveDelivery(1, { overdue_days: 14, ready_days: 5, centre_modes: {} });
    await w.service.saveDelivery(1, { overdue_days: 15, ready_days: 5, centre_modes: {} });
    expect(w.cfg.filter((r) => r.category === 'delivery')).toHaveLength(1);
    expect((await w.service.getDelivery()).settings.overdueDays).toBe(15);
  });
});

describe('offering credential fields (delivery mode and level overrides only)', () => {
  test('upserts by offering without issued_by_ttii, validates, audits', async () => {
    const w = world();
    const created = await w.service.saveOfferingSettings(4, { offering_id: 9, default_delivery_mode: 'via_centre', level: 'Diploma' });
    expect(created).toMatchObject({ status: 1, data: { offeringId: 9, defaultDeliveryMode: 'via_centre', level: 'Diploma' } });
    expect(w.offeringSettings.get(9)).toMatchObject({ issued_by_ttii: true });
    await w.service.saveOfferingSettings(4, { offering_id: 9, default_delivery_mode: 'digital', level: '' });
    expect(w.offeringSettings.get(9)).toMatchObject({ level: null, default_delivery_mode: 'digital' });
    expect(w.audit.map((a) => a.action)).toEqual(['Create', 'Edit']);
    expect((await w.service.saveOfferingSettings(4, { offering_id: 9, default_delivery_mode: 'pigeon' })).status).toBe(0);
    expect((await w.service.saveOfferingSettings(4, { offering_id: 9, level: 'PhD' })).status).toBe(0);
    expect((await w.service.saveOfferingSettings(4, { offering_id: 500 })).message).toBe('Offering not found.');
    expect((await w.service.listOfferingSettings()).rows).toEqual([{ offeringId: 9, defaultDeliveryMode: 'digital', level: null }]);
  });

  test('a legacy payload that still sends issued_by_ttii (even false) is accepted and the flag is not changed', async () => {
    const w = world({ docs: [{ offering_id: 3, document_no: 'TTII/CERT/2026/000001' }] });
    await w.service.saveOfferingSettings(4, { offering_id: 3, default_delivery_mode: 'digital' });
    const out = await w.service.saveOfferingSettings(4, { offering_id: 3, issued_by_ttii: false, default_delivery_mode: 'via_centre' });
    expect(out.status).toBe(1);
    expect(w.offeringSettings.get(3)).toMatchObject({ issued_by_ttii: true, default_delivery_mode: 'via_centre' });
  });
});

describe('grading schemes bind to TTII courses', () => {
  const grading = (courseIds: number[]) => ({ name: 'Scale', data: { scaleMax: 10, passMinimum: 40, courseIds, bands: [{ min: 0, max: 100, grade: 'A', points: 10 }] } });
  test('saves courseIds for TTII courses only and lists legacy offeringIds as their courses', async () => {
    const w = world({ courses: [1], offeringCourse: { 5: 1 } });
    expect((await w.service.save(1, 'grading', grading([1, 7]))).message).toBe('Choose TTII courses (courses whose certificate combination includes TTII).');
    expect((await w.service.save(1, 'grading', grading([1]))).status).toBe(1);
    w.cfg.push({ id: 50, category: 'grading', name: 'Old', offering_id: null, version: 1, effective_from: null, is_active: true, data: JSON.stringify({ offeringIds: [5] }), deleted_at: null, updated_at: null, created_at: null });
    const rows = (await w.service.list('grading')).rows;
    expect(rows.map((r) => (r.data as { courseIds: number[] }).courseIds)).toEqual([[1], [1]]);
  });
});

describe('before the migration (tables missing)', () => {
  test('reads degrade with the not-set-up message and writes refuse, never throw', async () => {
    const w = world({ missing: true });
    expect(await w.service.list('hold_reason')).toMatchObject({ ready: false, message: NOT_SET_UP_MESSAGE, rows: [] });
    expect(await w.service.listSeries()).toMatchObject({ ready: false, rows: [] });
    expect(await w.service.listOfferingSettings()).toMatchObject({ ready: false, rows: [] });
    expect((await w.service.getDelivery()).settings.overdueDays).toBe(10);
    expect(await w.service.save(1, 'hold_reason', { name: 'x' })).toEqual({ status: 0, message: NOT_SET_UP_MESSAGE });
    expect(await w.service.saveOfferingSettings(1, { offering_id: 1 })).toEqual({ status: 0, message: NOT_SET_UP_MESSAGE });
    expect(await w.service.saveDelivery(1, { overdue_days: 10, ready_days: 3 })).toEqual({ status: 0, message: NOT_SET_UP_MESSAGE });
  });
});
