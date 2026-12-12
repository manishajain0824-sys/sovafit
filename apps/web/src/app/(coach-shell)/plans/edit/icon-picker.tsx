'use client';

import { useId, useState } from 'react';
import { PLAN_ICON_KEYS, PlanIcon } from '@/components/icons/plan-icons';
import { cx } from '@/components/ui/cx';
import styles from './editor.module.css';

/** The icon of a package or feature: a button showing it, opening a searchable grid of the in-house set (the only icons allowed). */
export function IconPicker({ value, label, onChange }: { value: string; label: string; onChange: (key: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const panel = useId();
  const keys = PLAN_ICON_KEYS.filter((k) => k.includes(q.trim().toLowerCase().replace(/\s+/g, '-')));
  return (
    <div className={styles.picker}>
      <button type="button" className={styles.iconBtn} aria-label={`${label}: ${value}. Change icon`} aria-expanded={open} aria-controls={panel} onClick={() => setOpen((o) => !o)}>
        <PlanIcon name={value} size={22} />
      </button>
      {open ? (
        <div id={panel} className={styles.pickerPanel} role="group" aria-label={`${label} choices`}>
          <input className={styles.input} type="search" placeholder="Search icons" aria-label="Search icons" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className={styles.pickerGrid}>
            {keys.map((k) => (
              <button
                key={k}
                type="button"
                title={k}
                aria-label={k}
                aria-pressed={k === value}
                className={cx(styles.iconBtn, k === value && styles.iconOn)}
                onClick={() => {
                  onChange(k);
                  setOpen(false);
                  setQ('');
                }}
              >
                <PlanIcon name={k} size={22} />
              </button>
            ))}
            {keys.length === 0 ? <p className={styles.muted}>No icon matches.</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
