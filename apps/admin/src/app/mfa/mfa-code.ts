/**
 * The code to send: what the field shows when it has anything, else the state. A code typed before React took over the
 * page is in the field but not in state, so state alone could send '' (a wrong try toward the lock-out).
 */
export function codeToSend(fieldValue: string | null | undefined, stateValue: string): string {
  return (fieldValue ?? '').replace(/\s/g, '') || stateValue;
}

/** The address without a `code` query parameter, or null when it has none (a code must not stay in the address bar). */
export function withoutCodeParam(href: string): string | null {
  const url = new URL(href);
  if (!url.searchParams.has('code')) return null;
  url.searchParams.delete('code');
  return `${url.pathname}${url.search}${url.hash}`;
}
