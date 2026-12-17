'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import type { AdminRole } from '@/lib/roles';
import type { Theme } from '@/lib/theme';
import { bottomTabs, isActive, mainTab, menuFor } from '@/lib/nav';
import { Logo } from '@/components/ui/logo';
import { ThemeSwitch } from '@/components/ds/theme-switch';
import { NavIcon } from './nav-icon';
import styles from './admin-shell.module.css';

type Props = { name: string; role: AdminRole; staging: boolean; theme: Theme; children: ReactNode };

/**
 * One menu, three widths (CSS only): a grouped sidebar from 1200 px, a 76 px icon rail from 600, and on a phone a bottom
 * bar with a More sheet holding the whole grouped menu.
 */
export function AdminShell({ name, role, staging, theme, children }: Props) {
  const path = usePathname();
  // The page More was opened on: moving to another page closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const more = openOn === path;
  const groups = menuFor(role);
  const home = `/home/${mainTab(role)}`;
  const current = (active: boolean) => (active ? ('page' as const) : undefined);
  return (
    <div className={styles.shell}>
      <header className={styles.topbar}>
        <Logo />
      </header>
      {/* One tag for every width: the local and staging warning is in the page once. */}
      {staging ? <span className={styles.staging}>STAGING</span> : null}

      <nav aria-label="Admin" id="admin-menu" className={`${styles.nav} ${more ? styles.open : ''}`} onKeyDown={(e) => e.key === 'Escape' && setOpenOn(null)}>
        <span className={styles.brand}>
          <span className={styles.wide}><Logo /></span>
          <span className={styles.narrow}><Logo variant="mark" /></span>
        </span>
        <span className={styles.role}>ADMIN · {role.toUpperCase()}</span>
        <Link href={home} aria-current={current(path === home)} className={styles.link}>
          <NavIcon name="home" />
          <span>Home</span>
        </Link>
        {groups.map((g) => (
          <div key={g.tab.id} className={styles.group}>
            <Link href={g.tab.href} aria-current={current(path === g.tab.href && path !== home)} className={`${styles.link} ${styles.tab}`}>
              <NavIcon name={g.tab.id} />
              <span>{g.tab.label}</span>
            </Link>
            {g.links.map((l) => (
              <Link key={l.href} href={l.href} aria-current={current(isActive(path, l.href))} className={`${styles.link} ${styles.sub}`}>
                {l.label}
              </Link>
            ))}
          </div>
        ))}
        <span className={styles.spacer} />
        <ThemeSwitch initial={theme} />
        <span className={styles.who}>Signed in as {name} · 2-step on</span>
        <form action="/auth/sign-out" method="post">
          <button type="submit" className={styles.signOut}>Sign out</button>
        </form>
      </nav>

      <main className={styles.main}>{children}</main>

      <nav aria-label="Quick menu" className={styles.bar}>
        <Link href={home} aria-current={current(path === home)} className={styles.barItem}>
          <NavIcon name="home" />
          <span>Home</span>
        </Link>
        {bottomTabs(role).map((t) => (
          <Link key={t.id} href={t.href} aria-current={current(path === t.href && path !== home)} className={styles.barItem}>
            <NavIcon name={t.id} />
            <span>{t.label}</span>
          </Link>
        ))}
        <button type="button" className={styles.barItem} aria-expanded={more} aria-controls="admin-menu" onClick={() => setOpenOn(more ? null : path)}>
          <NavIcon name="more" />
          <span>{more ? 'Close' : 'More'}</span>
        </button>
      </nav>
    </div>
  );
}
