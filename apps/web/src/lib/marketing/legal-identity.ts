// Who runs Sovafit, as the public site's Terms, Privacy and Refund pages name it (app/marketing/{terms,privacy,refund}).
// Pure (no Next.js imports): gate.ts reads the flag below.
//
// Real values (owner, 11 Dec 2026): public text names only Sovafit Technologies, New Delhi, India. No personal name,
// street address or GST number. If LEGAL_IDENTITY_IS_PLACEHOLDER is true, the pages mark each value as a placeholder,
// and gate.ts ignores SITE_LEGAL_FINAL, so sovafit.app/privacy and /terms keep the current live pages.

export const LEGAL_IDENTITY = {
  /** The business that runs Sovafit. */
  name: 'Sovafit Technologies, a sole proprietorship',
  tradingAs: 'Sovafit',
  address: 'New Delhi, India',
  grievanceOfficer: 'Grievance Officer',
  /** Courts named in the Terms (governing law: India). */
  courtsCity: 'New Delhi',
} as const;

export type LegalIdentityField = keyof typeof LEGAL_IDENTITY;

/** True while LEGAL_IDENTITY holds made-up values. Must be false before the legal text can go live. */
export const LEGAL_IDENTITY_IS_PLACEHOLDER = false;
