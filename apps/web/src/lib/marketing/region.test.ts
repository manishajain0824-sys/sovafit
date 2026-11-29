import { describe, expect, it } from 'vitest';
import { countryName, marketFor, regionFor, regionOverride, siteHref } from './region';

describe('regionFor', () => {
  it('India by Cloudflare’s country, the USA prices everywhere else', () => {
    expect(regionFor('IN', null)).toBe('in');
    expect(regionFor('in', null)).toBe('in');
    expect(regionFor('US', null)).toBe('us');
    expect(regionFor('GB', null)).toBe('us');
    expect(regionFor(null, null)).toBe('us');
    expect(regionFor('XX', undefined)).toBe('us');
  });
  it('?region= wins both ways', () => {
    expect(regionFor('US', 'in')).toBe('in');
    expect(regionFor('IN', 'us')).toBe('us');
    expect(regionFor('IN', 'IN')).toBe('in');
    expect(regionFor('IN', 'fr')).toBe('in');
  });
  it('the market follows', () => {
    expect(marketFor('in')).toBe('inr');
    expect(marketFor('us')).toBe('usd');
  });
});

describe('regionOverride', () => {
  it('only in or us', () => {
    expect(regionOverride('in')).toBe('in');
    expect(regionOverride(['us', 'in'])).toBe('us');
    expect(regionOverride('de')).toBeNull();
    expect(regionOverride(undefined)).toBeNull();
  });
});

describe('siteHref', () => {
  it('keeps the override on site links, before a #fragment', () => {
    expect(siteHref('/pricing', null)).toBe('/pricing');
    expect(siteHref('/pricing', 'in')).toBe('/pricing?region=in');
    expect(siteHref('/pricing#questions', 'in')).toBe('/pricing?region=in#questions');
    expect(siteHref('/?x=1', 'us')).toBe('/?x=1&region=us');
  });
});

describe('countryName', () => {
  it('names a real country, nothing for unknown codes', () => {
    expect(countryName('IN')).toBe('India');
    expect(countryName('us')).toBe('United States');
    expect(countryName('XX')).toBeNull();
    expect(countryName('T1')).toBeNull();
    expect(countryName('')).toBeNull();
    expect(countryName('India')).toBeNull();
  });
});
