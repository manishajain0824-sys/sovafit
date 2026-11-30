// Safe for the browser: the Turnstile widget (a client component) needs this name, and turnstile.ts is server-only.

/** The hidden form field the widget fills (Cloudflare's own name). */
export const TURNSTILE_FIELD = 'cf-turnstile-response';

/** The widget's action per form: a token made for one form is refused by the others. */
export type TurnstileAction = 'sign_in' | 'forgot_password' | 'site_access' | 'site_contact' | 'site_gym' | 'sign_up' | 'sign_up_code';
