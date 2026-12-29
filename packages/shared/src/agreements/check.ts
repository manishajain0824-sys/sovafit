import { CURRENT_AGREEMENT_VERSIONS, type AgreementKind } from './versions';

/** The part of a user_agreements row that says what was agreed. */
export type SavedAgreement = { kind: string; version: string };

/** These texts at today's version: what a page showing them saves. */
export function currentAgreements(kinds: readonly AgreementKind[]): Partial<Record<AgreementKind, string>> {
  return Object.fromEntries(kinds.map((kind) => [kind, CURRENT_AGREEMENT_VERSIONS[kind]]));
}

/**
 * Which of these texts the person has not agreed to at today's version. An older version doesn't count: someone who
 * agreed to a draft is asked again. Empty: nothing to ask. The one check for "is an agreement missing?", so pass the
 * same list the page shows.
 */
export function stillToAgree(saved: readonly SavedAgreement[], kinds: readonly AgreementKind[]): AgreementKind[] {
  return kinds.filter((kind) => !saved.some((s) => s.kind === kind && s.version === CURRENT_AGREEMENT_VERSIONS[kind]));
}
