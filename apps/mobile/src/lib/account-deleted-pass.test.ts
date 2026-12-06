import { describe, expect, it } from 'vitest';
import { accountDeletedPassed, clearAccountDeletedPass, grantAccountDeletedPass } from './account-deleted-pass';

describe('account-deleted pass', () => {
  it('is closed until Delete account succeeds, so a link alone never signs anyone out', () => {
    expect(accountDeletedPassed()).toBe(false);
  });

  it('opens once the server confirmed the deletion, and closes again after sign-out', () => {
    grantAccountDeletedPass();
    expect(accountDeletedPassed()).toBe(true);
    expect(accountDeletedPassed()).toBe(true); // re-renders still see it
    clearAccountDeletedPass();
    expect(accountDeletedPassed()).toBe(false);
  });
});
