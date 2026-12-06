// Who runs Sovafit, as the public site's Terms, Privacy and Refund pages name it (app/marketing/{terms,privacy,refund}).
// Pure (no Next.js imports): gate.ts reads the flag below.
//
// These are MADE-UP values (owner decision, 30 Nov 2026) until the owner supplies the real name, address and court
// city. Replacing them is a go-live step (docs/runbooks/public-site.md, "Make it public"): put the real values here
// and set LEGAL_IDENTITY_IS_PLACEHOLDER to false in the same change. While it is true, the pages mark each value as a
// placeholder, and gate.ts ignores SITE_LEGAL_FINAL, so sovafit.app/privacy and /terms keep the current live pages.

export const LEGAL_IDENTITY = {
  /** The person (or, later, the company) that runs Sovafit. */
  name: 'Example Owner',
  tradingAs: 'Sovafit',
  address: '123 Example Road, Mumbai, Maharashtra 400001, India',
  grievanceOfficer: 'Example Owner',
  /** Courts named in the Terms (governing law: India). */
  courtsCity: 'Mumbai',
} as const;

export type LegalIdentityField = keyof typeof LEGAL_IDENTITY;

/** True while LEGAL_IDENTITY holds made-up values. Must be false before the legal text can go live. */
export const LEGAL_IDENTITY_IS_PLACEHOLDER = true;
