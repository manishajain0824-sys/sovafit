import { z } from 'zod';
import { JoinAgreement } from '../agreements/versions';
import { FirstName, LastName } from './schema';

/** Raw invite tokens are base64url (send-invite makes 43 characters); anything else cannot match. */
export const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,100}$/;

/** Same minimum as Supabase Auth's `minimum_password_length`. */
export const PASSWORD_MIN_LENGTH = 10;
/** bcrypt (Supabase Auth) fails on more than 72 bytes, so longer passwords are refused up front. */
export const PASSWORD_MAX_LENGTH = 72;

/** Length in UTF-8 bytes, which is what the 72 limit counts ("é" is 2 bytes, most emoji 4). */
export const passwordBytes = (password: string): number => new TextEncoder().encode(password).length;

/** Body of the accept-invite Edge Function: join a coach from the invite link with only a password. */
export const AcceptInviteRequest = z.object({
  token: z.string().regex(INVITE_TOKEN_PATTERN),
  // Not trimmed: a password is used exactly as typed.
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH)
    .refine((p) => passwordBytes(p) <= PASSWORD_MAX_LENGTH, 'Password is too long'),
  firstName: FirstName,
  lastName: LastName.default(''),
  /** ISO date of birth (age gate, 8 Dec 2026). The Edge Function refuses anyone under 18 (`under_18`). */
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** The "I'm 18 or older" tick box: must be ticked. */
  adult: z.literal(true).optional(),
  /** The texts agreed to on the join form. Absent from an app without the question: it still joins, and is asked later. */
  agreement: JoinAgreement.optional(),
}).refine(
  // Both or neither. Neither = a binary's built-in JS from before the age gate (a fresh install runs it on first
  // launch, before the OTA): the join goes through and the app then asks for the date of birth on Today.
  // TODO: require both (drop `.optional()` and this refine) once the minimum supported binary has the form.
  (r) => (r.dateOfBirth === undefined) === (r.adult === undefined),
  'Send the date of birth and the 18-or-older tick together.',
);
export type AcceptInviteRequest = z.infer<typeof AcceptInviteRequest>;

export const ACCEPT_INVITE_REASONS = [
  /** The invite link is unknown, cancelled or replaced by a resend. */
  'not_found',
  'expired',
  'used',
  /** A confirmed account already has this email: sign in instead (signing in links the coach). */
  'account_exists',
  /** The invited email belongs to a coach. */
  'coach_account',
  /** The account already trains with a different coach. */
  'other_coach',
  /** Supabase Auth refused the password (its strength rules can be stricter than ours on hosted projects). */
  'weak_password',
  /** The date of birth makes the person under 18: Sovafit is for adults 18 and over. */
  'under_18',
  /** The body failed validation (the app validates first, so this means an outdated or tampered client). */
  'invalid_request',
] as const;
export type AcceptInviteReason = (typeof ACCEPT_INVITE_REASONS)[number];

export const AcceptInviteResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), email: z.string() }),
  z.object({ ok: z.literal(false), reason: z.enum(ACCEPT_INVITE_REASONS) }),
]);
export type AcceptInviteResponse = z.infer<typeof AcceptInviteResponse>;
