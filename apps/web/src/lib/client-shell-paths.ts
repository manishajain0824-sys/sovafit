// The client page's addresses (/clients/<id> and its tabs), all answered by one prebuilt coach shell page,
// app/(coach-shell)/client-shell (served by worker.ts from the build, and by Next.js through the rewrite in
// next.config.ts). The browser reads which client and tab from the address. Pure: worker.ts, the page and the tests
// share it.

/** The built page every client page address shows (a SHELL_PAGES path). */
export const CLIENT_SHELL_PATH = '/client-shell';

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

/** The tab segments after /clients/<id>. `body` is Metrics' old name (its old links land on Metrics). */
export const CLIENT_TAB_SEGMENTS = ['training', 'metrics', 'limitations', 'food', 'nutrition', 'documents', 'forms', 'insights', 'settings', 'body'] as const;
export type ClientTabSegment = (typeof CLIENT_TAB_SEGMENTS)[number];

/**
 * The rewrites next.config.ts applies (afterFiles: a real page such as /clients/choose-active always wins). Only a
 * client uuid qualifies, so /clients/<anything else> stays a 404 as before. Keep in step with clientShellRoute (a test
 * checks both on the same addresses).
 */
export const CLIENT_SHELL_REWRITES = [
  { source: `/clients/:clientId(${UUID})`, destination: CLIENT_SHELL_PATH },
  { source: `/clients/:clientId(${UUID})/:tab(${CLIENT_TAB_SEGMENTS.join('|')})`, destination: CLIENT_SHELL_PATH },
  { source: `/clients/:clientId(${UUID})/forms/:formId`, destination: CLIENT_SHELL_PATH },
] as const;

export type ClientShellRoute = { clientId: string; tab: ClientTabSegment | null; formId: string | null };

const ROUTE = new RegExp(`^/clients/(${UUID})(?:/(${CLIENT_TAB_SEGMENTS.join('|')})(?:/([^/]+))?)?$`);

/** Which client page an address is, or null when it isn't one (the shell then has nothing to show). */
export function clientShellRoute(pathname: string): ClientShellRoute | null {
  const m = ROUTE.exec(pathname);
  if (!m) return null;
  const tab = (m[2] ?? null) as ClientTabSegment | null;
  // Only Forms has a deeper address (one form's answers).
  if (m[3] !== undefined && tab !== 'forms') return null;
  let formId: string | null = null;
  if (m[3] !== undefined) {
    try {
      formId = decodeURIComponent(m[3]);
    } catch {
      return null;
    }
  }
  return { clientId: m[1]!, tab, formId };
}
