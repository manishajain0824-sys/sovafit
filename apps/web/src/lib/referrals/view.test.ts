import { describe, expect, it } from 'vitest';
import { REFERRAL_CREDIT_CAP } from '@caltracker/shared';
import { SITE_HOST } from '@/lib/marketing/gate';
import { monthsSummary, referralLink, referralStage, shareMessage, siteOrigin, whatsAppUrl, type CreditRow } from './view';

const NOW = Date.parse('2026-12-19T10:00:00Z');
const credit = (over: Partial<CreditRow>): CreditRow => ({
  id: 'c1',
  source: 'referral',
  status: 'pending',
  earned_at: '2026-12-01T00:00:00Z',
  expires_at: '2027-03-01T00:00:00Z',
  applied_at: null,
  period_end_after: null,
  ...over,
});

describe('siteOrigin', () => {
  it('is the configured public site in production', () => {
    expect(siteOrigin('coach.sovafit.app')).toBe(`https://${SITE_HOST}`);
    expect(siteOrigin(null)).toBe(`https://${SITE_HOST}`);
  });
  it('is the local site (127.0.0.1, same port) when the coach site runs locally', () => {
    expect(siteOrigin('localhost:3000')).toBe('http://127.0.0.1:3000');
    expect(siteOrigin('127.0.0.1:3100')).toBe('http://127.0.0.1:3100');
    expect(siteOrigin('localhost')).toBe('http://127.0.0.1');
  });
  it('does not trust a look-alike host', () => {
    expect(siteOrigin('localhost.evil.com')).toBe(`https://${SITE_HOST}`);
  });
});

describe('referralLink', () => {
  it('puts the code in ?ref= on the site home page', () => {
    expect(referralLink('https://example.test', 'ABCD2345')).toBe('https://example.test/?ref=ABCD2345');
  });
  it('encodes anything odd in the code', () => {
    expect(referralLink('https://example.test', 'A B&')).toBe('https://example.test/?ref=A%20B%26');
  });
});

describe('share text', () => {
  it('says what the link is for and carries the link', () => {
    const msg = shareMessage('https://example.test/?ref=X');
    expect(msg).toContain('https://example.test/?ref=X');
    expect(msg).toMatch(/Sovafit/);
  });
  it('opens WhatsApp with the message filled in', () => {
    expect(whatsAppUrl('hi & bye')).toBe('https://wa.me/?text=hi%20%26%20bye');
  });
});

describe('referralStage', () => {
  it('names each stage in words, never colour alone, and never payment progress (D7)', () => {
    expect(referralStage('invited')).toEqual({ label: 'Signed up', tone: 'info', reason: null });
    expect(referralStage('earned')).toEqual({ label: 'Earned', tone: 'success', reason: null });
    const nc = referralStage('not_counted');
    expect(nc.label).toBe('Not counted');
    expect(nc.tone).toBe('neutral');
    expect(nc.reason).toBeTruthy();
    for (const s of ['invited', 'earned', 'not_counted', 'something_new']) {
      const v = referralStage(s);
      expect(`${v.label} ${v.reason ?? ''}`).not.toMatch(/pa(id|y)|refund|₹|\$/i);
    }
  });
  it('shows an unknown stage as signed up (the safest, least promising word)', () => {
    expect(referralStage('something_new').label).toBe('Signed up');
  });
});

describe('monthsSummary', () => {
  it('starts at 0 of 3 with nothing waiting', () => {
    expect(monthsSummary([], NOW)).toEqual({ earned: 0, cap: REFERRAL_CREDIT_CAP, waiting: [], lapsed: 0 });
    expect(REFERRAL_CREDIT_CAP).toBe(3);
  });

  it('counts referral months that were not voided, lapsed ones too (D3: still count toward the cap)', () => {
    const s = monthsSummary(
      [
        credit({ id: 'a', status: 'applied', applied_at: '2026-12-05T00:00:00Z' }),
        credit({ id: 'b', status: 'expired', expires_at: '2026-12-01T00:00:00Z' }),
        credit({ id: 'c', status: 'void' }),
        credit({ id: 'd', status: 'pending' }),
      ],
      NOW,
    );
    expect(s.earned).toBe(3);
    expect(s.lapsed).toBe(1);
  });

  it('does not count hand-given (admin) months toward x/3 (D4), but shows them as waiting', () => {
    const s = monthsSummary([credit({ id: 'g', source: 'admin', expires_at: '2027-02-01T00:00:00Z' })], NOW);
    expect(s.earned).toBe(0);
    expect(s.waiting).toEqual([{ id: 'g', expiresAt: '2027-02-01T00:00:00Z' }]);
  });

  it('lists waiting months soonest expiry first, with a month being used counted as waiting', () => {
    const s = monthsSummary(
      [
        credit({ id: 'late', expires_at: '2027-03-10T00:00:00Z' }),
        credit({ id: 'soon', status: 'claiming', expires_at: '2027-01-05T00:00:00Z' }),
      ],
      NOW,
    );
    expect(s.waiting.map((w) => w.id)).toEqual(['soon', 'late']);
  });

  it('treats a pending month past its date as lapsed, not waiting', () => {
    const s = monthsSummary([credit({ id: 'old', status: 'pending', expires_at: '2026-12-18T00:00:00Z' })], NOW);
    expect(s.waiting).toEqual([]);
    expect(s.lapsed).toBe(1);
    expect(s.earned).toBe(1);
  });

  it('never shows more than the cap', () => {
    const many = ['a', 'b', 'c', 'd'].map((id) => credit({ id, status: 'applied', applied_at: '2026-12-05T00:00:00Z' }));
    expect(monthsSummary(many, NOW).earned).toBe(3);
  });
});
