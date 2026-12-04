import { describe, expect, it } from 'vitest';
import { HOME_V2_EVERYONE, homeV2On } from './home-v2';

describe('homeV2On', () => {
  it('is off for everyone until it is rolled out', () => {
    expect(HOME_V2_EVERYONE).toBe(false);
  });
  it('internal accounts only, unless everyone gets it; unknown while the answer is loading', () => {
    expect(homeV2On({ everyone: false, internal: true })).toBe(true);
    expect(homeV2On({ everyone: false, internal: false })).toBe(false);
    expect(homeV2On({ everyone: false, internal: null })).toBeNull();
    expect(homeV2On({ everyone: true, internal: false })).toBe(true);
    expect(homeV2On({ everyone: true, internal: null })).toBe(true);
  });
});
