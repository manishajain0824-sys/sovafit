/**
 * What a server log line may say about an error: its class and its code / HTTP status, never its message or details
 * (a database message can quote a row's values: names, emails, message text). Website server logs are kept by
 * Cloudflare Workers Logs for 3 days, Edge Function logs by Supabase (docs/runbooks/monitoring.md). Example: `PostgrestError 23505`, `FunctionsHttpError 500`.
 */
const NAME = /^[A-Za-z][A-Za-z0-9_]{0,40}$/;
const CODE = /^[A-Za-z0-9_.-]{1,40}$/;

export function errorSummary(error: unknown): string {
  try {
    if (error === null || error === undefined) return 'no error';
    if (typeof error !== 'object') return typeof error;
    const e = error as { name?: unknown; code?: unknown; status?: unknown; constructor?: { name?: unknown } };
    const rawName = typeof e.name === 'string' && NAME.test(e.name) ? e.name : e.constructor?.name;
    const name = typeof rawName === 'string' && NAME.test(rawName) ? rawName : 'Error';
    const code = typeof e.code === 'string' && CODE.test(e.code) ? e.code : typeof e.code === 'number' ? String(e.code) : '';
    const status = typeof e.status === 'number' && Number.isInteger(e.status) ? String(e.status) : '';
    return [name, code, status].filter(Boolean).join(' ');
  } catch {
    return 'Error';
  }
}
