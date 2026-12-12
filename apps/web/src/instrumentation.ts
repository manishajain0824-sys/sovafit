import type { Instrumentation } from 'next';

/**
 * Next calls this for errors thrown while handling a request. Thrown server action, page render and route handler
 * errors are reported (as `server_error`, with `action:`/`render:`/`route:` + the route pattern as `where`): no
 * message, stack or request content leaves. Proxy (middleware) errors are left to Workers Logs.
 * Loaded lazily so pages that never error pay nothing; reporting never throws.
 */
const REPORTED = new Set(['action', 'render', 'route']);

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (!REPORTED.has(context.routeType)) return;
  const { reportRequestError } = await import('./lib/analytics/server');
  await reportRequestError(error, request, context);
};
