/** A meal's own page (read-only), keeping the list's search (?q=). */
export function mealHref(id: string, query: string | null | undefined): string {
  const q = (query ?? '').trim();
  return q ? `/meals/${id}?q=${encodeURIComponent(q)}` : `/meals/${id}`;
}
