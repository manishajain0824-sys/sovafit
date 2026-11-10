import { describe, expect, it } from 'vitest';
import { clientTestEmail, selfInviteMessage } from '../../src/invites/self-invite';

describe('clientTestEmail', () => {
  it('adds +client before the @', () => {
    expect(clientTestEmail('coach-luca@example.com')).toBe('coach-luca+client@example.com');
  });
  it('lowercases and trims', () => {
    expect(clientTestEmail('  Sam.Coach@Example.COM ')).toBe('sam.coach+client@example.com');
  });
  it('replaces an existing +tag instead of stacking them', () => {
    expect(clientTestEmail('sam+coach@example.com')).toBe('sam+client@example.com');
  });
});

describe('selfInviteMessage', () => {
  it('names the address to use instead', () => {
    expect(selfInviteMessage('coach-luca@example.com')).toBe(
      "That's your coach email. To test as a client, use coach-luca+client@example.com",
    );
  });
});
