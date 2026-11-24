/** A page as `readAllPages` takes it: the rows, or the rows with the total the server counted (first page only). */
export type Page<T> = readonly T[] | { rows: readonly T[]; total: number | null | undefined };

/**
 * Reads a list that may be longer than one server answer. Supabase returns at most `max_rows` (1000) rows per request
 * and cuts the rest silently, so the Metrics loaders ask page by page until a page comes back empty. Each next page
 * starts after the rows actually returned, so a server cap smaller than `size` still loses nothing.
 * `page(from, to, first)` reads rows from..to inclusive (PostgREST .range) in a stable order. For the first page
 * (`first`) it may also return the exact total (`{ rows, total }`, from `{ count: 'exact' }`): when that first answer
 * already holds every row, reading stops there instead of asking again just to get an empty page.
 * Stops with an error after `maxRows`, rather than loading without end.
 */
export async function readAllPages<T>(
  page: (from: number, to: number, first: boolean) => Promise<Page<T>>,
  size = 1000,
  maxRows = 100_000,
): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const first = out.length === 0;
    const answer = await page(out.length, out.length + size - 1, first);
    const rows = 'rows' in answer ? answer.rows : answer;
    if (rows.length === 0) return out;
    out.push(...rows);
    if (out.length >= maxRows) throw new Error(`More than ${maxRows} rows.`);
    if (first && 'rows' in answer && typeof answer.total === 'number' && out.length >= answer.total) return out;
  }
}
