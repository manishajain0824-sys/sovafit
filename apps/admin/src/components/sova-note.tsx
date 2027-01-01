import type { ReactNode } from 'react';
import styles from './sova.module.css';

/** The drawn warning box: why Sova can't be turned on yet. */
export function SovaNote({ children }: { children: ReactNode }) {
  return (
    <div className={styles.note}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M12 4l9 16H3zM12 10v4M12 17v.5" />
      </svg>
      <div>
        Clients can’t turn Sova off yet
        <span>{children}</span>
      </div>
    </div>
  );
}
