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
