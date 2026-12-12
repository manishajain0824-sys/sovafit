import type { ReactNode } from 'react';
import coach from '../(coach)/coach.module.css';
import styles from './shell.module.css';

/** The coach frame while the browser checks the session: a quiet sidebar and the page's own placeholder. */
export function ShellFrame({ children }: { children: ReactNode }) {
  return (
    <div className={coach.shell}>
      <div className={styles.aside} aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i} className={styles.navBlock} />
        ))}
      </div>
      <main id="main-content" tabIndex={-1} className={coach.content}>
        {children}
      </main>
    </div>
  );
}

/** A list page loading: title, subtitle, a filter and rows. Announced once to screen readers. */
export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className={styles.stack} aria-busy="true">
      <span className={styles.srOnly} role="status">
        Loading
      </span>
      <span className={styles.title} />
      <span className={styles.line} />
      <span className={styles.pill} />
      <div className={styles.rows}>
        {Array.from({ length: rows }, (_, i) => (
          <span key={i} className={styles.row} />
        ))}
      </div>
    </div>
  );
}
