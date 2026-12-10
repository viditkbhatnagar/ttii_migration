import { describe, expect, it } from 'vitest';
import { toResult } from '../src/public/credential-verify/credential-verify-api';
import {
  cell, certificateTiles, completionTiles, firstWord, longDate, marksheetTiles, validateManual, viewKind, visibleColumns,
} from '../src/public/credential-verify/credential-verify-model';

const base = { verificationId: 'TTII-AAAA', status: 'valid', learner: 'A B', programme: 'P' };

describe('credential verify page model', () => {
  it('formats dates without timezone shift', () => {
    expect(longDate('2026-12-07')).toBe('7 December 2026');
    expect(longDate('2027-01-01')).toBe('1 January 2027');
    expect(longDate(null)).toBe('');
    expect(longDate('garbage')).toBe('');
  });

  it('selects the view', () => {
    expect(viewKind(toResult({ ...base, status: 'revoked' }))).toBe('revoked');
    expect(viewKind(toResult({ ...base, status: 'superseded' }))).toBe('superseded');
    expect(viewKind(toResult({ ...base, status: 'nope' }))).toBe('not_found');
    expect(viewKind(toResult({ ...base, kind: 'completion' }))).toBe('completion');
    expect(viewKind(toResult({ ...base, kind: 'graded', subjects: [{ code: 'X', total: 90 }] }))).toBe('marksheet');
    expect(viewKind(toResult({ ...base, kind: 'graded' }))).toBe('certificate');
  });

  it('omits empty tiles and optional label', () => {
    const r = toResult({ ...base, cgpa: '10.00', cgpaScale: 10, grade: 'O', gradeLabel: null, examSession: '' });
    const tiles = certificateTiles(r);
    expect(tiles.map((t) => t.label)).toEqual(['CGPA', 'Grade']);
    expect(tiles[0]?.suffix).toBe('/ 10');
    expect(tiles[1]?.note).toBeUndefined();
  });

  it('builds completion and marksheet tiles', () => {
    const c = toResult({ ...base, kind: 'completion', durationText: '3 months', learningHours: 40, completionDate: '2026-11-02' });
    expect(completionTiles(c).map((t) => t.value)).toEqual(['3 months', '40 hours', '2 November 2026']);
    expect(completionTiles(toResult({ ...base, durationText: '1 month' }))).toHaveLength(1);
    expect(marksheetTiles(toResult({ ...base, credits: null, result: 'Pass', cgpa: '9.1' })).map((t) => t.label)).toEqual(['CGPA', 'Final result']);
  });

  it('hides subject columns that are null everywhere', () => {
    const r = toResult({ ...base, subjects: [{ code: 'A', credits: 4, internal: null, theory: 60, practical: null }, { code: 'B', credits: 2, internal: null, theory: null, practical: 50 }] });
    expect(visibleColumns(r.subjects ?? [])).toEqual({ credits: true, internal: false, theory: true, practical: true });
    expect(cell(null)).toBe('–');
    expect(cell(0)).toBe('0');
  });

  it('validates the manual form', () => {
    const both = validateManual({ id: '', name: '' });
    expect(both.id).toBeDefined();
    expect(both.name).toBeDefined();
    expect(validateManual({ id: 'TTII-1', name: ' ' }).name).toBeDefined();
    expect(validateManual({ id: 'TTII-1', name: 'Fathima' })).toEqual({});
    expect(firstWord('  Suzmin Fathima ')).toBe('Suzmin');
  });
});
