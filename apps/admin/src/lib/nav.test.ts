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
  const PAGES: Record<AdminRole, string[]> = {
    owner: ['/overview', '/coaches', '/clients', '/shared-foods', '/billing', '/logs', '/admins'],
    support: ['/overview', '/coaches', '/clients', '/shared-foods', '/logs'],
    readonly: ['/overview', '/coaches', '/clients', '/logs'],
  };
  const grouped = (role: AdminRole) => Object.fromEntries(menuFor(role).map((g) => [g.tab.id, g.links.map((l) => l.label)]));
  it('lists each page once, with the money log for owners only and shared foods for people who may decide', () => {
    for (const role of ROLES) expect([...links(role)].sort()).toEqual([...PAGES[role]].sort());
  });
  it('gives each page one home: Overview under Business, people under Support', () => {
    expect(grouped('owner')).toEqual({ business: ['Overview'], support: ['Coaches', 'Clients'], billing: ['Billing log'], content: ['Shared foods'], health: ['Activity', 'Admins'], growth: [] });
    expect(grouped('support')).toEqual({ support: ['Overview', 'Coaches', 'Clients', 'Shared foods'], health: ['Activity'] });
    expect(grouped('readonly')).toEqual({ business: ['Overview', 'Coaches', 'Clients'], health: ['Activity'] });
  });
});

describe('bottomTabs (phone)', () => {
  it('takes up to four tabs before More, in the sidebar order', () => {
    expect(ROLES.map((r) => bottomTabs(r).map((t) => t.id))).toEqual([['business', 'support', 'billing', 'health'], ['support', 'health'], ['business', 'health']]);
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
    expect(whoSees('content')).toBe('Owners only');
    expect(whoSees('health')).toBe('Owners, support and read-only admins');
  });
});
