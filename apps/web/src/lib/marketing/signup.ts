import { COACH_HOST, PASSWORD_MIN_LENGTH, UNDER_18_MESSAGE, checkBirthDate, isDisposableEmail } from '@caltracker/shared';
import { HONEYPOT_FIELD, isEmail } from './site-form';

// Coach self sign-up (billing spec §4 step 2, §8.3): the form's fields, the 6-digit code and where the new coach signs
// in. Pure, so it is unit-tested; the server actions are app/marketing/signup/actions.ts.

/** Supabase Auth (bcrypt) ignores anything after 72 bytes, so longer passwords are refused rather than cut. */
export const PASSWORD_MAX_LENGTH = 72;
export const SIGNUP_LIMITS = { name: 100, business: 80, email: 254 } as const;

export type SignupField = 'name' | 'business' | 'email' | 'password' | 'dob' | 'adult' | 'code';

export type SignupDetails = {
  firstName: string;
  lastName: string;
  business: string;
  email: string;
  password: string;
  /** The browser's IANA time zone, for dates in emails; null when missing or unknown. */
  timezone: string | null;
  /** Optional for coaches (age gate, 8 Dec 2026): an adult's ISO date of birth, or null when left blank. */
  dateOfBirth: string | null;
};

export type SignupParse = { ok: true; data: SignupDetails } | { ok: false; field: SignupField | null; message: string };

function line(v: FormDataEntryValue | null): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex -- removing control characters is the point
  return v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function validTimeZone(tz: string): string | null {
  if (!tz || tz.length > 64) return null;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

export function parseSignup(form: FormData): SignupParse {
  if (line(form.get(HONEYPOT_FIELD))) return { ok: false, field: null, message: 'honeypot' };
  const name = line(form.get('name'));
  const business = line(form.get('business'));
  const email = line(form.get('email')).toLowerCase();
  const passwordValue = form.get('password');
  const password = typeof passwordValue === 'string' ? passwordValue : '';
  if (!name) return { ok: false, field: 'name', message: 'Enter your name.' };
  if (name.length > SIGNUP_LIMITS.name) return { ok: false, field: 'name', message: `Keep your name under ${SIGNUP_LIMITS.name} characters.` };
  if (!business || !/[\p{L}\p{N}]/u.test(business)) return { ok: false, field: 'business', message: 'Enter your business name.' };
  if (business.length > SIGNUP_LIMITS.business) {
    return { ok: false, field: 'business', message: `Keep the business name to ${SIGNUP_LIMITS.business} characters.` };
  }
  if (!email) return { ok: false, field: 'email', message: 'Enter your email address.' };
  if (!isEmail(email)) return { ok: false, field: 'email', message: 'Enter an email address like name@example.com.' };
  if (isDisposableEmail(email)) {
    return { ok: false, field: 'email', message: 'Temporary email addresses can’t be used. Use the email you work with.' };
  }
  const weak = passwordProblem(password);
  if (weak) return { ok: false, field: 'password', message: weak };
  const dob = parseCoachBirthDate(form.get('dob'));
  if (!dob.ok) return dob;
  if (form.get('adult') !== 'on') return { ok: false, field: 'adult', message: 'Tick the box to confirm you’re 18 or older.' };
  const space = name.indexOf(' ');
  return {
    ok: true,
    data: {
      firstName: space < 0 ? name : name.slice(0, space),
      lastName: space < 0 ? '' : name.slice(space + 1),
      business,
      email,
      password,
      timezone: validTimeZone(line(form.get('timezone'))),
      dateOfBirth: dob.date,
    },
  };
}

/** Tomorrow's date in UTC: the latest "today" anywhere, so an 18th birthday already begun in the coach's zone counts. */
export function utcTomorrow(now = Date.now()): string {
  return new Date(now + 86_400_000).toISOString().slice(0, 10);
}

/**
 * The coach's optional date of birth (an `<input type="date">`, so YYYY-MM-DD): blank is fine; anyone under 18 is
 * refused even with the box ticked. Checked again when the account is made, and by the database.
 */
export function parseCoachBirthDate(
  v: FormDataEntryValue | null,
  today = utcTomorrow(),
): { ok: true; date: string | null } | { ok: false; field: 'dob'; message: string } {
  const raw = typeof v === 'string' ? v.trim() : '';
  if (!raw) return { ok: true, date: null };
  const birth = checkBirthDate(raw, today);
  if (birth.ok) return { ok: true, date: birth.date };
  return { ok: false, field: 'dob', message: birth.reason === 'under_18' ? UNDER_18_MESSAGE : 'Check your date of birth.' };
}

/** What's wrong with the password, or null when it is fine (Supabase Auth's minimum, bcrypt's maximum). */
export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `Choose a password of at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (password.length > PASSWORD_MAX_LENGTH) return `Keep the password to ${PASSWORD_MAX_LENGTH} characters.`;
  return null;
}

/** Six random digits (Web Crypto, any host). */
export function newSignupCode(): string {
  const n = new Uint32Array(1);
  // Rejection sampling keeps every code equally likely.
  do crypto.getRandomValues(n);
  while (n[0]! >= 4_294_000_000);
  return String(n[0]! % 1_000_000).padStart(6, '0');
}

/** "123 456" → "123456"; anything but 6 digits → null. */
export function parseSignupCode(v: FormDataEntryValue | null): string | null {
  if (typeof v !== 'string') return null;
  const code = v.replace(/\s+/g, '');
  return /^\d{6}$/.test(code) ? code : null;
}

/**
 * The server secret the code hashes are keyed with. Production: SIGNUP_CODE_PEPPER (Worker secret), 32+ characters,
 * nothing else. Development: SIGNUP_CODE_PEPPER, else RECOVERY_CODE_PEPPER (16+ characters). Null: none (production
 * then refuses sign-ups).
 */
export function signupPepper(env: Record<string, string | undefined> = process.env): string | null {
  if (env.NODE_ENV === 'production') {
    const s = env.SIGNUP_CODE_PEPPER?.trim() ?? '';
    return s.length >= 32 ? s : null;
  }
  for (const v of [env.SIGNUP_CODE_PEPPER, env.RECOVERY_CODE_PEPPER]) {
    const s = v?.trim() ?? '';
    if (s.length >= 16) return s;
  }
  return null;
}

/**
 * What the database stores and compares: HMAC-SHA-256 (keyed with the pepper) of the code bound to this sign-up, so
 * the 6-digit codes can't be tried offline from a copy of the table.
 */
export async function signupCodeHash(signupId: string, code: string, pepper: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(`sovafit-signup:${signupId}:${code}`));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The coach site for a sign-up made on `host` (the request Host). Session cookies are per host, so the new coach
 * signs in there. Local and e2e: the site runs on 127.0.0.1 and the coach site on localhost, same port.
 */
export function coachOrigin(host: string | null): string {
  const m = /^(?:127\.0\.0\.1|localhost)(:\d+)?$/.exec(host ?? '');
  if (m) return `http://localhost${m[1] ?? ''}`;
  return `https://${COACH_HOST}`;
}
