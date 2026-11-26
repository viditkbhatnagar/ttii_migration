import { describe, expect, test } from 'vitest';

import { builtInMatches, toBuiltInTemplates, TEMPLATES_INTRO } from '../src/admin/pages/credentials/settings/settings-model';

const raw = [
  { id: 'ttii-certificate', name: 'TTII Certificate (built-in design)', docType: 'certificate', appliesTo: 'All TTII courses', available: true, note: 'Used automatically when no custom template applies.' },
  { id: 'ttii-marksheet-pg-diploma', name: 'TTII Marksheet - PG Diploma (built-in design)', docType: 'marksheet', appliesTo: 'Level: PG Diploma', available: false, note: '' },
  { name: 'no id' },
];

describe('built-in templates (web model)', () => {
  test('shapes the API entries and drops malformed ones', () => {
    const list = toBuiltInTemplates(raw);
    expect(list.map((b) => b.id)).toEqual(['ttii-certificate', 'ttii-marksheet-pg-diploma']);
    expect(list[0]?.available).toBe(true);
    expect(list[1]?.available).toBe(false);
    expect(toBuiltInTemplates(undefined)).toEqual([]);
  });
  test('search and the document-type filter apply to them', () => {
    const [cert, sheet] = toBuiltInTemplates(raw) as [ReturnType<typeof toBuiltInTemplates>[number], ReturnType<typeof toBuiltInTemplates>[number]];
    expect(builtInMatches(cert, '', '')).toBe(true);
    expect(builtInMatches(cert, '', 'marksheet')).toBe(false);
    expect(builtInMatches(sheet, 'pg diploma', 'marksheet')).toBe(true);
    expect(builtInMatches(sheet, 'zzz', '')).toBe(false);
  });
  test('the explanatory line tells admins when a custom template is needed', () => {
    expect(TEMPLATES_INTRO).toMatch(/built in and used automatically/);
    expect(TEMPLATES_INTRO).toMatch(/upload the PDF \(A4\)/);
  });
});
