'use client';

import { useId, type ReactNode } from 'react';
import styles from './forms.module.css';

/** A labelled on/off switch (board QN3: Required, Flag for follow-up, Follow-up, "Other / details" box). */
export function SwitchRow({ label, help, checked, onChange, icon }: { label: string; help?: string; checked: boolean; onChange: (on: boolean) => void; icon?: ReactNode }) {
  const id = useId();
  return (
    <div className={styles.switchRow}>
      <span className={styles.switchText}>
        <span id={`${id}-l`} className={styles.switchLabel}>
          {icon}
          {label}
        </span>
        {help ? (
          <span id={`${id}-h`} className={styles.caption}>
            {help}
          </span>
        ) : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-l`}
        aria-describedby={help ? `${id}-h` : undefined}
        className={styles.switch}
        onClick={() => onChange(!checked)}
      >
        <span className={styles.srOnly}>{checked ? 'On' : 'Off'}</span>
      </button>
    </div>
  );
}
