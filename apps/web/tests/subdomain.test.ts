import { describe, expect, it } from 'vitest';

import { portalForHostname } from '../src/lib/subdomain';

describe('portalForHostname', () => {
  it('maps the three live subdomains', () => {
    expect(portalForHostname('admin.teachersindia.in', 'teachersindia.in')).toBe('admin');
    expect(portalForHostname('learn.teachersindia.in', 'teachersindia.in')).toBe('student');
    expect(portalForHostname('admissions.teachersindia.in', 'teachersindia.in')).toBe('centre');
  });

  it('maps the test-site hosts only when the test prefix is configured', () => {
    expect(portalForHostname('test-admin.teachersindia.in', 'teachersindia.in', 'test-')).toBe(
      'admin',
    );
    expect(portalForHostname('test-learn.teachersindia.in', 'teachersindia.in', 'test-')).toBe(
      'student',
    );
    expect(portalForHostname('test-admissions.teachersindia.in', 'teachersindia.in', 'test-')).toBe(
      'centre',
    );
    expect(portalForHostname('test-admin.teachersindia.in', 'teachersindia.in')).toBeNull();
  });

  it('returns null for unknown hosts and when no base domain is set', () => {
    expect(portalForHostname('teachersindia.in', 'teachersindia.in')).toBeNull();
    expect(portalForHostname('lms.teachersindia.in', 'teachersindia.in')).toBeNull();
    expect(portalForHostname('admin.example.com', 'teachersindia.in')).toBeNull();
    expect(portalForHostname('localhost', undefined)).toBeNull();
  });
});
