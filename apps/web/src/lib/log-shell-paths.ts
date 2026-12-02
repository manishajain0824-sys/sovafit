// A logged workout's address (/clients/<id>/logs/<id>), answered by one prebuilt coach shell page,
// app/(coach-shell)/log-shell (served by worker.ts from the build for a plain load, and by Next.js through the rewrite in
// next.config.ts for an in-app navigation). The browser reads which client and log from the address. Pure: worker.ts,
// the page and the tests share it.

/** The built page every log address shows (a SHELL_PAGES path). */
export const LOG_SHELL_PATH = '/log-shell';

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

/**
 * The rewrite next.config.ts applies (afterFiles). Only uuids qualify, so /clients/<id>/logs/<anything else> stays a
 * 404 as before. Keep in step with logShellRoute (a test checks both on the same addresses).
 */
export const LOG_SHELL_REWRITES = [{ source: `/clients/:clientId(${UUID})/logs/:logId(${UUID})`, destination: LOG_SHELL_PATH }] as const;

const ROUTE = new RegExp(`^/clients/(${UUID})/logs/(${UUID})$`);

/** Which log an address shows, or null when it isn't a log page. */
export function logShellRoute(pathname: string): { clientId: string; logId: string } | null {
  const m = ROUTE.exec(pathname);
  return m ? { clientId: m[1]!, logId: m[2]! } : null;
}
