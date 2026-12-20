// Who runs Sovafit, as the public site's Terms, Privacy and Refund pages name it (app/marketing/{terms,privacy,refund}).
// Pure (no Next.js imports): gate.ts reads the flag below.
//
// Real values (owner, 14 Dec 2026): the trade name Sovafit Technologies, the support and grievance emails, the named
// Grievance Officer (required by the IT Rules 2021 and E-Commerce Rules 2020: name, designation, contact) and the Delhi
// courts. Owner decision (20 Dec 2026): the public site shows the trade name, city, support email (also the grievance
// address) and the named Grievance Officer only: no phone, street address, GSTIN or legal-name line.
// While LEGAL_IDENTITY_IS_PLACEHOLDER is true the pages show the Draft banner, and gate.ts ignores SITE_LEGAL_FINAL,
// so sovafit.app/privacy and /terms keep the current live pages.

export const LEGAL_IDENTITY = {
  /** The business that runs Sovafit. */
  name: 'Sovafit Technologies',
  /** City and country; no street address on the public site. */
  address: 'New Delhi, India',
  supportEmail: 'support@sovafit.app',
  /** Name, designation (IT Rules 2021 and E-Commerce Rules 2020 require a named officer). The only personal name on the site. */
  grievanceOfficer: 'Manisha Jain, Grievance Officer (Proprietor), Sovafit Technologies',
  grievanceEmail: 'support@sovafit.app',
  /** Courts named in the Terms (governing law: India). */
  courtsCity: 'New Delhi',
} as const;

export type LegalIdentityField = keyof typeof LEGAL_IDENTITY;

/** False since 20 Dec 2026 (owner filled the identity; lawyer/CA review of the text is still advised). Must be false before the legal text can go live. */
export const LEGAL_IDENTITY_IS_PLACEHOLDER = false;
