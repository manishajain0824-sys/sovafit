/** Digits only: what the 6-digit field keeps of anything typed or pasted. */
export const digitsOnly = (value: string) => value.replace(/\D/g, '');

/**
 * The code to send: what the field shows when it has anything, else the state. A code typed before React took over the
 * page is in the field but not in state (hydration keeps the field's text and leaves state at ''), so state alone could
 * send '' and count as a wrong try toward the lockout.
 */
export function codeToSend(kind: 'code' | 'recovery', fieldValue: string | null | undefined, stateValue: string): string {
  const field = kind === 'code' ? digitsOnly(fieldValue ?? '') : (fieldValue ?? '').trim();
  return field || stateValue;
}

/**
 * The address without a `code` query parameter, or null when it has none. A submit before the page's script loaded once
 * put the 6-digit code in the address (a plain GET form): it must not stay in the address bar or the history.
 */
export function withoutCodeParam(href: string): string | null {
  const url = new URL(href);
  if (!url.searchParams.has('code')) return null;
  url.searchParams.delete('code');
  return `${url.pathname}${url.search}${url.hash}`;
}

/** What a form's named text field shows right now (null when the form has no such field). */
export function fieldValue(form: HTMLFormElement, name: string): string | null {
  const el = form.elements.namedItem(name);
  return el instanceof HTMLInputElement ? el.value : null;
}
