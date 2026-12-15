// Who runs Sovafit, as the public site's Terms, Privacy and Refund pages name it (app/marketing/{terms,privacy,refund}).
// Pure (no Next.js imports): gate.ts reads the flag below.
//
// Real values (owner, 14 Dec 2026): the trade name Sovafit Technologies, the support and grievance emails, the named
// Grievance Officer (required by the IT Rules 2021 and E-Commerce Rules 2020: name, designation, contact) and the Delhi
// courts. The seller's legal name, full address, phone and GSTIN are NOT here: the repo is public, so they come from
// NEXT_PUBLIC_SELLER_* variables (seller.ts). The final text needs the owner's sign-off of the open items in
// ~/sovafit-ops/reviews/legal-audit-fable.md.
// While LEGAL_IDENTITY_IS_PLACEHOLDER is true the pages show the Draft banner, and gate.ts ignores SITE_LEGAL_FINAL,
// so sovafit.app/privacy and /terms keep the current live pages.

export const LEGAL_IDENTITY = {
  /** The business that runs Sovafit. */
  name: 'Sovafit Technologies',
  /** City and country; the full address is a build variable (seller.ts). */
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
