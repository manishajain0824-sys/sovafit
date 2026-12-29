import { currentAgreements, type AgreementKind } from '@caltracker/shared';

/** The texts the coach sign-up form names (app/marketing/signup/page.tsx). /signup and /refund open together. */
export const SIGNUP_TEXTS: readonly AgreementKind[] = ['terms', 'privacy', 'refunds'];

/**
 * The texts /set-password names, checks for and saves: all three follow this one list.
 * No 'refunds' yet: /refund sends signed-out visitors to sign-in until the public site opens, and we never record a yes
 * to a page the person couldn't open. Once it opens, add 'refunds' here; coaches without it are then asked again.
 */
export const SET_PASSWORD_TEXTS: readonly AgreementKind[] = ['terms', 'privacy'];

/** The hidden field that says which texts, at which version, were on the page. */
export const SHOWN_FIELD = 'agreement_shown';
export const shownValue = (kinds: readonly AgreementKind[]): string => JSON.stringify(currentAgreements(kinds));

/** The note back from a form: a version for each of exactly these texts, as it was shown. Null: no such note. */
export function parseShown(value: unknown, kinds: readonly AgreementKind[]): Partial<Record<AgreementKind, string>> | null {
  if (typeof value !== 'string') return null;
  let note: unknown;
  try {
    note = JSON.parse(value);
  } catch {
    return null;
  }
  if (typeof note !== 'object' || note === null || Array.isArray(note)) return null;
  const versions = Object.entries(note);
  const complete = versions.length === kinds.length && kinds.every((kind) => versions.some(([k, v]) => k === kind && typeof v === 'string' && v !== '' && v.length <= 40));
  return complete ? Object.fromEntries(versions) : null;
}
