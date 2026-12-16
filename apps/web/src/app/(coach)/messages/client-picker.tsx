'use client';

import { useState } from 'react';
import { smartFilter } from '@caltracker/shared';
import { SearchBox } from '@/components/ui';
import styles from './group.module.css';

/** A searchable tick list of clients, for a group or a broadcast. Never more than `max` can be ticked. */
export function ClientPicker({
  clients,
  picked,
  onChange,
  max,
}: {
  clients: { id: string; name: string }[];
  picked: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  max: number;
}) {
  const [query, setQuery] = useState('');
  const shown = smartFilter(clients, query, (c) => c.name);
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    onChange(next);
  };
  return (
    <div className={styles.picker}>
      <SearchBox label="Search clients" value={query} onChange={setQuery} />
      <p className={styles.caption} aria-live="polite">{`${picked.size} picked (up to ${max})`}</p>
      {clients.length === 0 ? <p className={styles.caption}>No clients to pick.</p> : null}
      <ul className={styles.choices} aria-label="Clients">
        {shown.map((c) => (
          <li key={c.id}>
            <label className={styles.choice}>
              <input type="checkbox" checked={picked.has(c.id)} disabled={!picked.has(c.id) && picked.size >= max} onChange={() => toggle(c.id)} />
              <span>{c.name}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
