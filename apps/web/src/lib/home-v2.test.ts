import { describe, expect, it } from 'vitest';
import { HOME_V2_EVERYONE, homeV2On, homeV2Shown } from './home-v2';

describe('homeV2On', () => {
  it('is on for every coach (rolled out 4 Dec 2026)', () => {
    expect(HOME_V2_EVERYONE).toBe(true);
    expect(homeV2On({ everyone: HOME_V2_EVERYONE, internal: null })).toBe(true);
    expect(homeV2On({ everyone: HOME_V2_EVERYONE, internal: false })).toBe(true);
  });
  it('internal accounts only, unless everyone gets it; unknown while the answer is loading', () => {
    expect(homeV2On({ everyone: false, internal: true })).toBe(true);
    expect(homeV2On({ everyone: false, internal: false })).toBe(false);
    expect(homeV2On({ everyone: false, internal: null })).toBeNull();
    expect(homeV2On({ everyone: true, internal: false })).toBe(true);
    expect(homeV2On({ everyone: true, internal: null })).toBe(true);
  });
});

describe('homeV2Shown', () => {
  it('never waits: the hint decides until the answer lands, then the answer wins', () => {
    expect(homeV2Shown(null, false)).toBe(false);
    expect(homeV2Shown(null, true)).toBe(true);
    expect(homeV2Shown(false, true)).toBe(false);
    expect(homeV2Shown(true, false)).toBe(true);
  });
});
