import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TrialBanner, trialBannerText } from './trial-banner';

describe('trial banner', () => {
  it('counts the days left, singular for the last day', () => {
    expect(trialBannerText({ kind: 'trial', daysLeft: 30, endsAt: '2026-12-31T00:00:00Z' })).toBe('Free trial: 30 days left. Every feature, up to 15 clients.');
    expect(trialBannerText({ kind: 'trial', daysLeft: 1, endsAt: '2026-12-31T00:00:00Z' })).toBe('Free trial: 1 day left. Every feature, up to 15 clients.');
  });

  it('after the trial: the Free plan with 5 clients, and nothing deleted', () => {
    expect(trialBannerText({ kind: 'ended' })).toBe('Your free trial has ended. You’re on the Free plan: up to 5 clients. Nothing is deleted.');
  });

  it('after the trial: "See plans", but not while an old plan may still charge', () => {
    expect(renderToStaticMarkup(<TrialBanner state={{ kind: 'ended' }} />)).toContain('See plans');
    const html = renderToStaticMarkup(<TrialBanner state={{ kind: 'ended' }} planBlocked />);
    expect(html).not.toContain('See plans');
    expect(html).toContain('>Subscription</a>');
  });

  it('links to the Subscription page, and renders nothing without a trial', () => {
    const html = renderToStaticMarkup(<TrialBanner state={{ kind: 'trial', daysLeft: 3, endsAt: '2026-12-31T00:00:00Z' }} />);
    expect(html).toContain('href="/subscription"');
    expect(html).toContain('role="status"');
    expect(renderToStaticMarkup(<TrialBanner state={{ kind: 'none' }} />)).toBe('');
  });
});
