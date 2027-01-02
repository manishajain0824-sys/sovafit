import type { AdminRole } from './roles';

/**
 * The menu: six role tabs and the pages grouped under them. It only hides; every page and the database still check the
 * role themselves, with today's rank until the capability table exists.
 */
export type TabId = 'business' | 'support' | 'billing' | 'content' | 'health' | 'growth';
export type Tab = { id: TabId; label: string; href: string };

const tab = (id: TabId, label: string): Tab => ({ id, label, href: `/home/${id}` });
const TABS: readonly Tab[] = [
  tab('business', 'Business'),
  tab('support', 'Support'),
  tab('billing', 'Billing'),
  tab('content', 'Content'),
  tab('health', 'Health'),
  tab('growth', 'Growth'),
];

const ROLE_TABS: Record<AdminRole, readonly TabId[]> = {
  owner: TABS.map((t) => t.id),
  support: ['support', 'health'],
  readonly: ['business', 'health'],
};

const MAIN_TAB: Record<AdminRole, TabId> = { owner: 'business', support: 'support', readonly: 'health' };

/** Today's pages. `fallback` = where the link goes for a role without its tab, so nobody loses a page. */
const PAGES: ReadonlyArray<{ href: string; label: string; tab: TabId; fallback: TabId; ownerOnly?: true }> = [
  { href: '/overview', label: 'Overview', tab: 'business', fallback: 'support' },
  // Sova's cost sits with the business (drawing admin-usage-v2); any admin can read it, as the Coaches page.
  { href: '/sova-use', label: 'Sova use', tab: 'business', fallback: 'support' },
  { href: '/coaches', label: 'Coaches', tab: 'support', fallback: 'business' },
  { href: '/clients', label: 'Clients', tab: 'support', fallback: 'business' },
  { href: '/billing', label: 'Billing log', tab: 'billing', fallback: 'billing', ownerOnly: true },
  { href: '/logs', label: 'Activity', tab: 'health', fallback: 'health' },
  { href: '/admins', label: 'Admins', tab: 'health', fallback: 'health', ownerOnly: true },
];

export const tabsFor = (role: AdminRole): Tab[] => TABS.filter((t) => ROLE_TABS[role].includes(t.id));

export const mainTab = (role: AdminRole): TabId => MAIN_TAB[role];

export function menuFor(role: AdminRole) {
  const visible = ROLE_TABS[role];
  const pages = PAGES.filter((p) => !p.ownerOnly || role === 'owner');
  return tabsFor(role).map((t) => ({
    tab: t,
    links: pages.filter((p) => (visible.includes(p.tab) ? p.tab : p.fallback) === t.id).map(({ href, label }) => ({ href, label })),
  }));
}

/** The phone bar: up to four of the person's tabs, in the sidebar's order; More sits after them. */
export function bottomTabs(role: AdminRole): Tab[] {
  const order: readonly TabId[] = role === 'owner' ? ['business', 'support', 'billing', 'health'] : ROLE_TABS[role];
  return order.map((id) => TABS.find((t) => t.id === id)!);
}

/** The audit log is part of Activity. */
const PART_OF: Readonly<Record<string, string>> = { '/logs': '/audit' };
const under = (path: string, href: string) => path === href || path.startsWith(`${href}/`);
export const isActive = (path: string, href: string): boolean => under(path, href) || (href in PART_OF && under(path, PART_OF[href]!));

export const parseTab = (value: string): TabId | null => TABS.find((t) => t.id === value)?.id ?? null;

const ROLE_NAMES: ReadonlyArray<[AdminRole, string]> = [['owner', 'Owners'], ['support', 'support'], ['readonly', 'read-only admins']];

/** Who has this tab, in words, for the line under each Home's title. */
export function whoSees(id: TabId): string {
  const names = ROLE_NAMES.filter(([role]) => ROLE_TABS[role].includes(id)).map(([, name]) => name);
  return names.length === 1 ? `${names[0]} only` : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
