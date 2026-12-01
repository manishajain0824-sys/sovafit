'use client';

import { usePathname } from 'next/navigation';
import styles from './legal.module.css';

/** The header links: the other legal page, then Sign in (the Privacy board shows "Terms · Sign in"). Plain links: see layout.tsx. */
export function LegalNav() {
  const other = usePathname() === '/terms' ? { href: '/privacy', label: 'Privacy' } : { href: '/terms', label: 'Terms' };
  return (
    <nav aria-label="Legal" className={styles.nav}>
      <a href={other.href}>{other.label}</a>
      <a href="/sign-in">Sign in</a>
    </nav>
  );
}
