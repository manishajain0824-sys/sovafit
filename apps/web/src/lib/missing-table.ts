/**
 * The web can deploy before a database change does. Postgres says 42P01 (undefined_table) and PostgREST says PGRST205
 * (table not in its schema cache) when a table isn't there yet. Reads of optional data treat that as "nothing yet".
 * Any other error is a real failure and is left to the caller.
 */
export function isMissingTableError(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === '42P01' || error?.code === 'PGRST205';
}
