import { normalizePathname } from '@ttii/frontend-core';

/**
 * Whether `target` (a path, optionally with a ?query) is where the browser
 * already is. The query counts: /x?exam=5 → /x is a real navigation (a page's
 * "back to the list" link), so only an identical path AND query is a no-op.
 */
export function isCurrentLocation(target: string, location: Pick<Location, 'pathname' | 'search'>): boolean {
  return normalizePathname(target) === `${normalizePathname(location.pathname)}${location.search}`;
}

/** In-app navigation: push the href and tell the router (popstate). */
export function navigateTo(pathname: string): void {
  if (typeof window === 'undefined') return;
  if (isCurrentLocation(pathname, window.location)) return;
  window.history.pushState({}, '', normalizePathname(pathname));
  window.dispatchEvent(new PopStateEvent('popstate'));
}
