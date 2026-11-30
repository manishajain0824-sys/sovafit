// Claims the public site may only make once they are true (legal review, 29 Nov 2026, M14/M15). Both are off unless
// the Worker variable is exactly "true", so a missing or mistyped value keeps the cautious wording. Pure, so the
// tests and the pages share it. How to switch them on: docs/runbooks/public-site.md.

export type SiteClaims = {
  /** SITE_GST_REGISTERED: Sovafit has a GSTIN, so India prices may say they include GST. */
  gstRegistered: boolean;
  /** SITE_CHECKOUT_LIVE: coaches can pay in the app, so the site may describe paying, cancelling and changing plans. */
  checkoutLive: boolean;
};

export function siteClaims(env: Record<string, string | undefined> = process.env): SiteClaims {
  const on = (v: string | undefined) => v?.trim().toLowerCase() === 'true';
  return { gstRegistered: on(env.SITE_GST_REGISTERED), checkoutLive: on(env.SITE_CHECKOUT_LIVE) };
}
