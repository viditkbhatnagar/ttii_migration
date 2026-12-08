import { describe, expect, test } from 'vitest';

import { ADMIN_NAV_TREE, isNavGroup } from '../src/admin/routing/admin-nav-tree';
import {
  ALL_CREDENTIAL_PERMISSIONS, NO_CREDENTIAL_PERMISSIONS, canOpenCredentialPage, filterCredentialNav, toCredentialPermissions,
} from '../src/admin/pages/credentials/credential-permissions';
import {
  buildPayload, emptyForm, formFromRow, numberExample, presetComponents, savesNewVersion, toConfigRows, toCourseOptions, type ConfigRow,
} from '../src/admin/pages/credentials/settings/settings-model';
import { EMPTY_OFFERING_FILTERS, filterOfferings, offeringCsvRows, sortOfferings, toOfferingRows } from '../src/admin/pages/offering/offering-list-model';

// Credential Manager settings (web): menu gating, payload shaping, and the retired offering TTII switch.

const childIds = (tree: ReturnType<typeof filterCredentialNav>): string[] => {
  const g = tree.find((e) => isNavGroup(e) && e.id === 'credential-manager');
  return g && isNavGroup(g) ? g.children.map((c) => c.id) : [];
};

describe('Credential Manager menu gating', () => {
  test('page rules from the prototype: settings, reports, dashboard (any), others need access', () => {
    const only = (k: keyof typeof NO_CREDENTIAL_PERMISSIONS) => ({ ...NO_CREDENTIAL_PERMISSIONS, [k]: true });
    expect(canOpenCredentialPage('credential-settings', only('settings'))).toBe(true);
    expect(canOpenCredentialPage('credential-settings', only('access'))).toBe(false);
    expect(canOpenCredentialPage('credential-reports', only('reports'))).toBe(true);
    expect(canOpenCredentialPage('credential-dashboard', only('reports'))).toBe(true);
    expect(canOpenCredentialPage('credential-dashboard', only('revoke'))).toBe(false);
    expect(canOpenCredentialPage('credential-ready', only('settings'))).toBe(false);
    expect(canOpenCredentialPage('credential-delivery', only('access'))).toBe(true);
  });

  test('filters only the credential group; Super Admin sees all; unknown permissions hide it', () => {
    expect(childIds(filterCredentialNav(ADMIN_NAV_TREE, 1, null))).toHaveLength(7);
    expect(childIds(filterCredentialNav(ADMIN_NAV_TREE, 8, ALL_CREDENTIAL_PERMISSIONS))).toHaveLength(7);
    expect(childIds(filterCredentialNav(ADMIN_NAV_TREE, 8, null))).toEqual([]);
    expect(childIds(filterCredentialNav(ADMIN_NAV_TREE, 8, NO_CREDENTIAL_PERMISSIONS))).toEqual([]);
    expect(childIds(filterCredentialNav(ADMIN_NAV_TREE, 8, { ...NO_CREDENTIAL_PERMISSIONS, settings: true }))).toEqual(['credential-dashboard', 'credential-settings']);
    const trimmed = filterCredentialNav(ADMIN_NAV_TREE, 8, NO_CREDENTIAL_PERMISSIONS);
    expect(trimmed.length).toBe(ADMIN_NAV_TREE.length - 1);
  });

  test('toCredentialPermissions fails closed on junk', () => {
    expect(toCredentialPermissions({ access: 'yes', settings: true })).toEqual({ ...NO_CREDENTIAL_PERMISSIONS, settings: true });
    expect(toCredentialPermissions(null)).toEqual(NO_CREDENTIAL_PERMISSIONS);
  });
});

describe('settings payloads', () => {
  test('a rule form round-trips through the row shape; an active rule saves a new version', () => {
    const form = { ...emptyForm(), courseId: '4', effectiveFrom: '2026-11-12', ruleType: 'Assignment + Exam (all subjects)', components: presetComponents('Assignment + Exam (all subjects)') };
    const payload = buildPayload('rule', form, null);
    expect(payload).toMatchObject({ course_id: 4, effective_from: '2026-11-12' });
    expect((payload.data as { components: unknown[] }).components).toHaveLength(2);
    const row: ConfigRow = { id: 9, name: '', courseId: 4, version: 2, effectiveFrom: '2026-11-12', active: true, data: payload.data as Record<string, unknown> };
    expect(formFromRow('rule', row)).toMatchObject({ courseId: '4', ruleType: 'Assignment + Exam (all subjects)' });
    expect(savesNewVersion('rule', row)).toBe(true);
    expect(savesNewVersion('rule', { ...row, active: false })).toBe(false);
    expect(savesNewVersion('template', row)).toBe(false);
    expect(buildPayload('rule', form, 9)).toMatchObject({ id: 9 });
  });

  test('a template picks course OR level, never both; defaults print everything but Photo', () => {
    const f = emptyForm();
    expect(f.fields).not.toContain('Photo');
    expect(f.fields).toHaveLength(13);
    expect(buildPayload('template', { ...f, name: 'T', courseId: '3', level: 'Diploma' }, null)).toMatchObject({ course_id: 3, data: { level: null } });
    expect(buildPayload('template', { ...f, name: 'T', level: 'Degree' }, null)).toMatchObject({ course_id: null, data: { level: 'Degree' } });
  });

  test('number series example and the default grading scheme shape', () => {
    expect(numberExample({ prefix: 'TTII/CERT', year: '2026', padding: '6', nextNumber: '1' })).toBe('TTII-CERT-2026-000001');
    expect(numberExample({ prefix: 'TI-CER', year: '2026', padding: '4', nextNumber: '2' })).toBe('TI-CER-2026-0002');
    const grading = buildPayload('grading', { ...emptyForm(), name: 'S' }, null);
    expect((grading.data as { bands: Array<{ grade: string }> }).bands.map((b) => b.grade)).toEqual(['O', 'A+', 'A', 'B+', 'B', 'C', 'F']);
  });
});

describe('Course Offerings list has no TTII credential column, filter or CSV column', () => {
  const rows = toOfferingRows([{ id: '3', title: 'A' }, { id: '4', title: 'B' }]);

  test('rows, filters and CSV carry nothing about TTII credentials', () => {
    expect(rows[0]).not.toHaveProperty('credentialIssued');
    expect(EMPTY_OFFERING_FILTERS).not.toHaveProperty('ttii');
    expect(filterOfferings(rows, EMPTY_OFFERING_FILTERS)).toHaveLength(2);
    expect(offeringCsvRows(rows)[0]).not.toContain('Credential issued by TTII');
    expect(sortOfferings(rows, 'title', 'asc')).toHaveLength(2);
  });
});

describe('course-scoped settings rows', () => {
  test('rows read courseId; options read the TTII courses with a derived level', () => {
    expect(toConfigRows([{ id: 1, name: '', courseId: 16, version: 1, effectiveFrom: '2026-11-01', active: true, data: {} }])[0]).toMatchObject({ courseId: 16 });
    expect(toConfigRows([{ id: 2, courseId: null }])[0]?.courseId).toBeNull();
    expect(toCourseOptions([{ id: 16, title: 'Diploma in X', level: 'Diploma' }])).toEqual([{ id: 16, title: 'Diploma in X', level: 'Diploma' }]);
  });
  test('a grading form carries courseIds', () => {
    const payload = buildPayload('grading', { ...emptyForm(), name: 'S', courseIds: [16, 18] }, null);
    expect((payload.data as { courseIds: number[] }).courseIds).toEqual([16, 18]);
  });
});

describe('sidebar', () => {
  test('the stub Documents Manager group is no longer listed (CM-15)', () => {
    expect(ADMIN_NAV_TREE.some((e) => e.id === 'documents-manager')).toBe(false);
  });
});
