import { afterEach, describe, expect, it, vi } from 'vitest';
import { isCurrentLocation, navigateTo } from '../src/lib/navigate.js';

describe('isCurrentLocation', () => {
  it('treats the same path and query as the current location', () => {
    expect(isCurrentLocation('/admin/Exam_result/index', { pathname: '/admin/Exam_result/index', search: '' })).toBe(true);
    expect(isCurrentLocation('/admin/Exam_result/index?exam=5', { pathname: '/admin/Exam_result/index', search: '?exam=5' })).toBe(true);
    expect(isCurrentLocation('/admin/Exam_result/index/', { pathname: '/admin/Exam_result/index', search: '' })).toBe(true);
  });

  it('a different query is a real navigation (back from ?exam=5 to the list)', () => {
    expect(isCurrentLocation('/admin/Exam_result/index', { pathname: '/admin/Exam_result/index', search: '?exam=5' })).toBe(false);
    expect(isCurrentLocation('/admin/Exam_result/index?exam=6', { pathname: '/admin/Exam_result/index', search: '?exam=5' })).toBe(false);
  });
});

// No DOM in this test run: a minimal window whose pushState moves location.
function fakeWindow(start: string) {
  const [pathname, query = ''] = start.split('?');
  const location = { pathname, search: query ? `?${query}` : '' };
  const pushState = vi.fn((_s: unknown, _t: string, url: string) => {
    const [p, q = ''] = url.split('?');
    location.pathname = p;
    location.search = q ? `?${q}` : '';
  });
  const dispatchEvent = vi.fn();
  vi.stubGlobal('window', { location, history: { pushState }, dispatchEvent });
  vi.stubGlobal('PopStateEvent', class { constructor(public type: string) {} });
  return { location, pushState, dispatchEvent };
}

describe('navigateTo', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leaves ?exam= for the bare list path and fires popstate (the "All exam results" link)', () => {
    const w = fakeWindow('/admin/Exam_result/index?exam=5');
    navigateTo('/admin/Exam_result/index');
    expect(w.location.pathname + w.location.search).toBe('/admin/Exam_result/index');
    expect(w.dispatchEvent).toHaveBeenCalledTimes(1);
  });

  it('does nothing when already at that exact path and query', () => {
    const w = fakeWindow('/admin/Exam_result/index?exam=5');
    navigateTo('/admin/Exam_result/index?exam=5');
    expect(w.pushState).not.toHaveBeenCalled();
    expect(w.dispatchEvent).not.toHaveBeenCalled();
  });

  it('still opens an exam from the list', () => {
    const w = fakeWindow('/admin/Exam_result/index');
    navigateTo('/admin/Exam_result/index?exam=5');
    expect(w.location.search).toBe('?exam=5');
  });
});
