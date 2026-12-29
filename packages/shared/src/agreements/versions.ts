import { z } from 'zod';

/** The texts a person can agree to. The database holds the same list (public.agreement_versions). */
export const AGREEMENT_KINDS = ['terms', 'privacy', 'refunds', 'health_data'] as const;
export type AgreementKind = (typeof AGREEMENT_KINDS)[number];

/**
 * The version of each text shown today. Save only the texts the page really showed and the person could open: the
 * server never adds one (a coach page without the refund policy saves terms and privacy alone).
 * DRAFTS: the lawyer has not approved the texts yet.
 * To change one: a small migration that inserts the new (kind, version) into public.agreement_versions, and the same
 * name here (test/agreements/versions.test.ts keeps the two in step). Never remove or rename an old version: the people
 * who agreed to it keep their row, and an app that still shows the old text must still be able to save it.
 */
export const CURRENT_AGREEMENT_VERSIONS: Readonly<Record<AgreementKind, string>> = {
  terms: 'draft-2026-12-24',
  privacy: 'draft-2026-12-24',
  refunds: 'draft-2026-12-24',
  health_data: 'draft-2026-12-24',
};

/** Where the person agreed (user_agreements.source). */
export const AGREEMENT_SOURCES = [
  /** Joining a coach from an invite. */
  'join',
  /** A client who had already joined, asked once in the app. */
  'existing_client',
  /** A coach signing up on the website. */
  'coach_signup',
  /** A coach whose account we made: they agree on /set-password. */
  'coach_invite',
  /** A coach who already had an account, asked on /set-password when they reset their password. */
  'existing_coach',
] as const;
export type AgreementSource = (typeof AGREEMENT_SOURCES)[number];

/** Only the shape: which versions exist is the database's decision, so an app with an older text can still join. */
const AgreementVersion = z.string().regex(/^[a-z0-9][a-z0-9.-]{0,39}$/);

/** Agreement sent with a join: which version of each text was on the screen. All three or no agreement at all. */
export const JoinAgreement = z.strictObject({
  terms: AgreementVersion,
  privacy: AgreementVersion,
  health_data: AgreementVersion,
});
export type JoinAgreement = z.infer<typeof JoinAgreement>;
