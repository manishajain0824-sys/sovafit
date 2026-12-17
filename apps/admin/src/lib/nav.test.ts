import { describe, expect, it } from 'vitest';
import { bottomTabs, isActive, mainTab, menuFor, parseTab, tabsFor, whoSees } from './nav';
import type { AdminRole } from './roles';

const ROLES: AdminRole[] = ['owner', 'support', 'readonly'];
const ids = (role: AdminRole) => tabsFor(role).map((t) => t.id);
const links = (role: AdminRole) => menuFor(role).flatMap((g) => g.links.map((l) => l.href));

describe('tabs by role', () => {
  it('gives owners all six', () => expect(ids('owner')).toEqual(['business', 'support', 'billing', 'content', 'health', 'growth']));
  it('gives support Support and Health', () => expect(ids('support')).toEqual(['support', 'health']));
  it('gives readonly Business and Health', () => expect(ids('readonly')).toEqual(['business', 'health']));
  it('opens each role on its main tab', () => expect(ROLES.map(mainTab)).toEqual(['business', 'support', 'health']));
});

describe('menuFor', () => {
  const everyone = ['/overview', '/coaches', '/clients', '/logs', '/billing'];
  it('keeps every page each role could open before, exactly once', () => {
    for (const role of ROLES) {
      const got = links(role);
      expect(new Set(got).size).toBe(got.length);
      expect([...got].sort()).toEqual([...everyone, ...(role === 'owner' ? ['/admins'] : [])].sort());
    }
  });
  it('groups pages under their tab', () => {
    const owner = Object.fromEntries(menuFor('owner').map((g) => [g.tab.id, g.links.map((l) => l.label)]));
    expect(owner).toEqual({
      business: ['Overview', 'Coaches'],
      support: ['Clients'],
      billing: ['Billing log'],
      content: [],
      health: ['Activity', 'Admins'],
      growth: [],
    });
  });
});

describe('bottomTabs (phone)', () => {
  it('takes up to four tabs before More, the main one first', () => {
    expect(ROLES.map((r) => bottomTabs(r).map((t) => t.id))).toEqual([['business', 'support', 'billing', 'health'], ['support', 'health'], ['health', 'business']]);
  });
});

describe('isActive and parseTab', () => {
  it('matches the page and pages under it only', () => {
    expect(isActive('/coaches/abc', '/coaches')).toBe(true);
    expect(isActive('/coaches-old', '/coaches')).toBe(false);
    expect(isActive('/audit', '/logs')).toBe(true);
  });
  it('accepts only real tab names', () => {
    expect(parseTab('health')).toBe('health');
    expect(parseTab('money')).toBeNull();
  });
});

describe('whoSees', () => {
  it('names the roles that have each tab', () => {
    expect(whoSees('business')).toBe('Owners and read-only admins');
    expect(whoSees('support')).toBe('Owners and support');
    expect(whoSees('billing')).toBe('Owners only');
    expect(whoSees('health')).toBe('Owners, support and read-only admins');
  });
});
