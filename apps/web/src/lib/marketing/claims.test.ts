import { describe, expect, it } from 'vitest';
import { siteClaims } from './claims';

describe('siteClaims', () => {
  it('is off by default', () => {
    expect(siteClaims({})).toEqual({ gstRegistered: false, checkoutLive: false });
  });

  it('is on only for "true"', () => {
    expect(siteClaims({ SITE_GST_REGISTERED: ' TRUE ', SITE_CHECKOUT_LIVE: 'true' })).toEqual({
      gstRegistered: true,
      checkoutLive: true,
    });
    for (const v of ['1', 'yes', 'on', 'false', '']) {
      expect(siteClaims({ SITE_GST_REGISTERED: v, SITE_CHECKOUT_LIVE: v })).toEqual({
        gstRegistered: false,
        checkoutLive: false,
      });
    }
  });
});
