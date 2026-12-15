// Who runs Sovafit, as the public site's Terms, Privacy and Refund pages name it (app/marketing/{terms,privacy,refund}).
// Pure (no Next.js imports): gate.ts reads the flag below.
//
// Real values (owner, 14 Dec 2026): public text names only Sovafit Technologies, New Delhi, India. No personal name,
// street address or GST number (GSTIN stays a 'pending CA' pill on the pages). The one personal name is the
// Grievance Officer, which the IT Rules 2021 and E-Commerce Rules 2020 require (name, designation, contact).
// The lawyer/CA still reviews the final text before it goes live.
// While LEGAL_IDENTITY_IS_PLACEHOLDER is true the pages show the Draft banner, and gate.ts ignores SITE_LEGAL_FINAL,
// so sovafit.app/privacy and /terms keep the current live pages.

export const LEGAL_IDENTITY = {
  /** The business that runs Sovafit. */
  name: 'Sovafit Technologies',
  tradingAs: 'Sovafit',
  /** City only, by owner decision. */
  address: 'New Delhi, India',
  supportEmail: 'support@sovafit.app',
  /** Name, designation (IT Rules 2021 and E-Commerce Rules 2020 require a named officer). The only personal name on the site. */
  grievanceOfficer: 'Manisha Jain, Grievance Officer (Proprietor), Sovafit Technologies',
  grievanceEmail: 'grievance@sovafit.app',
  /** Courts named in the Terms (governing law: India). */
  courtsCity: 'New Delhi',
} as const;

export type LegalIdentityField = keyof typeof LEGAL_IDENTITY;

/** True until the lawyer/CA review is done. Must be false before the legal text can go live. */
export const LEGAL_IDENTITY_IS_PLACEHOLDER = true;
