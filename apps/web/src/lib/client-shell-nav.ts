import { clientShellRoute } from './client-shell-paths';

// In-place moves inside the client page's shell (app/(coach-shell)/client-shell): the page follows the address, so
// another client page address needs only a history change (which Next.js's router follows), never a request to the
// server. Anything else is a real navigation and goes through the router as before (`fallback`). Browser only.

/**
 * Opens `href` in place when it is a client page address (true), else leaves it to the caller (false).
 * `scroll: false` keeps the page where it is (as the router's own option); another tab otherwise starts at the top.
 */
export function moveInPlace(href: string, { replace = false, scroll = true }: { replace?: boolean; scroll?: boolean } = {}): boolean {
  if (typeof window === 'undefined') return false;
  const url = new URL(href, window.location.href);
  if (url.origin !== window.location.origin || !clientShellRoute(url.pathname)) return false;
  const otherTab = url.pathname !== window.location.pathname;
  const to = `${url.pathname}${url.search}${url.hash}`;
  if (replace) window.history.replaceState(null, '', to);
  else window.history.pushState(null, '', to);
  // The page itself is never scrolled by Next.js's router (app/(coach-shell)/client-shell/page.tsx), so this is all.
  if (scroll && otherTab && !url.hash) window.scrollTo(0, 0);
  return true;
}

/** router.push / router.replace for code that may run on the client page: in place when it can be. */
export function navigate(
  router: { push: (href: string, o?: { scroll?: boolean }) => void; replace: (href: string, o?: { scroll?: boolean }) => void },
  href: string,
  options: { replace?: boolean; scroll?: boolean } = {},
): void {
  if (moveInPlace(href, options)) return;
  const o = options.scroll === false ? { scroll: false } : undefined;
  if (options.replace) router.replace(href, o);
  else router.push(href, o);
}
