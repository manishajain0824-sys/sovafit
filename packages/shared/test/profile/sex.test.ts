import { describe, expect, it } from 'vitest';
import { PROFILE_SEXES, isProfileSex, profileSexRowValue, typicalSexOf } from '../../src/profile/sex';

describe('profile sex', () => {
  it('has the three choices the database allows', () => {
    expect(PROFILE_SEXES).toEqual(['female', 'male', 'prefer_not_to_say']);
    expect(isProfileSex('male')).toBe(true);
    expect(isProfileSex('other')).toBe(false);
    expect(isProfileSex(null)).toBe(false);
  });
  it('shows a typical range for female or male only', () => {
    expect(typicalSexOf('female')).toBe('female');
    expect(typicalSexOf('male')).toBe('male');
    expect(typicalSexOf('prefer_not_to_say')).toBeNull();
    expect(typicalSexOf(null)).toBeNull();
    expect(typicalSexOf('x')).toBeNull();
  });
  it('reads as the Profile row value', () => {
    expect(profileSexRowValue('prefer_not_to_say')).toBe('Prefer not to say');
    expect(profileSexRowValue(null)).toBe('Add');
  });
});
