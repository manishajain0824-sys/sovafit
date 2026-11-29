import { describe, expect, it } from 'vitest';
import { accountInitials, accountLine, signOutMessage } from './settings-logic';

describe('account header', () => {
  it('shows initials from the name, else the email', () => {
    expect(accountInitials('Maya Thompson-Richardson', 'maya@example.com')).toBe('MT');
    expect(accountInitials('Maya Ann Lee', null)).toBe('ML');
    expect(accountInitials('Cher', null)).toBe('C');
    expect(accountInitials(null, 'maya@example.com')).toBe('M');
    expect(accountInitials('  ', null)).toBe('?');
  });
  it('says the email and who coaches the client', () => {
    expect(accountLine('maya@example.com', 'Luca')).toBe('maya@example.com · coached by Luca');
    expect(accountLine('maya@example.com', null)).toBe('maya@example.com');
    expect(accountLine(null, null)).toBe('');
  });
});

describe('signOutMessage', () => {
  it('says the phone forgets its copies when nothing is waiting', () => {
    expect(signOutMessage(0)).toBe('Your data is safe in your account. This phone forgets everything it saved for you.');
  });
  it('warns that unsent items are deleted', () => {
    expect(signOutMessage(1)).toBe('1 item hasn’t been sent yet (messages, meals, form answers or workouts). Signing out deletes it from this phone.');
    expect(signOutMessage(3)).toContain('3 items haven’t been sent yet');
    expect(signOutMessage(3)).toContain('deletes them');
  });
});
