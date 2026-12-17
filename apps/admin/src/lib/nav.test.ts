import { describe, expect, it } from 'vitest';
import { bottomTabs, isActive, mainTab, menuFor, parseTab, tabsFor } from './nav';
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
  const everyone = ['/overview', '/coaches', '/clients', '/logs', '/billing', '/audit'];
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
      health: ['Logs', 'Audit log', 'Admins'],
      growth: [],
    });
  });
});

describe('bottomTabs (phone)', () => {
  it('takes up to three tabs between Home and More', () => {
    expect(ROLES.map((r) => bottomTabs(r).map((t) => t.id))).toEqual([['support', 'billing', 'health'], ['support', 'health'], ['business', 'health']]);
  });
});

describe('isActive and parseTab', () => {
  it('matches the page and pages under it only', () => {
    expect(isActive('/coaches/abc', '/coaches')).toBe(true);
    expect(isActive('/coaches-old', '/coaches')).toBe(false);
  });
  it('accepts only real tab names', () => {
    expect(parseTab('health')).toBe('health');
    expect(parseTab('money')).toBeNull();
  });
});
