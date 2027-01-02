'use client';

import { Fragment, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { SovaClient } from '@/lib/sova/tools';
import { ChevronIcon } from './icons';
import base from './sova.module.css';
import styles from './workout.module.css';

// What the workout and the meal plan cards share: chips, lists of people, and whether the page is online.

const online = (cb: () => void) => {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
};
export const useOnline = () => useSyncExternalStore(online, () => navigator.onLine, () => true);

export function ChipRow({ children }: { children: ReactNode }) {
  return <div className={`${base.wrap} ${styles.chips}`}>{children}</div>;
}
export function ChipButton({ label, on, onClick }: { label: string; on?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`${base.pill} ${styles.chip} ${on ? styles.chipOn : ''}`} aria-pressed={on} onClick={onClick}>
      {label}
    </button>
  );
}

export function People({ people, onPick }: { people: { client: SovaClient; line: string }[]; onPick: (c: SovaClient) => void }) {
  return (
    <>
      {people.map(({ client, line }) => (
        <button key={client.id} type="button" className={`${base.row} ${styles.rowButton}`} onClick={() => onPick(client)}>
          <span className={base.grow}>
            <b>{client.name}</b>
            <small>{line}</small>
          </span>
          <span className={base.chev}>
            <ChevronIcon />
          </span>
        </button>
      ))}
    </>
  );
}

/** Rows of answers to one question: each tap puts the picks in the write box. */
export function AskRows({ rows, label, fill }: { rows: string[][]; label?: (row: string[]) => string | null; fill: (text: string) => void }) {
  const [picks, setPicks] = useState<(string | null)[]>(() => rows.map(() => null));
  const pick = (row: number, answer: string) => {
    const next = picks.map((p, i) => (i === row ? (p === answer ? null : answer) : p));
    setPicks(next);
    fill(next.filter((p) => p !== null).join(', '));
  };
  return rows.map((labels, row) => (
    <Fragment key={row}>
      {label?.(labels) ? <p className={base.lab}>{label(labels)}</p> : null}
      <ChipRow>
        {labels.map((l) => (
          <ChipButton key={l} label={l} on={picks[row] === l} onClick={() => pick(row, l)} />
        ))}
      </ChipRow>
    </Fragment>
  ));
}

export function PickMore({ people, next, onNext, onBack }: { people: SovaClient[]; next: string; onNext: (clients: SovaClient[]) => void; onBack: () => void }) {
  const [on, setOn] = useState<string[]>([]);
  return (
    <>
      <p className={base.lab}>Give it to more clients</p>
      {people.length === 0 ? <p className={base.fine}>There is no one else to give it to.</p> : null}
      <div className={styles.list}>
        {people.map((c) => (
          <label key={c.id} className={styles.tick}>
            <input type="checkbox" checked={on.includes(c.id)} onChange={() => setOn((x) => (x.includes(c.id) ? x.filter((id) => id !== c.id) : [...x, c.id]))} />
            {c.name}
          </label>
        ))}
      </div>
      <div className={`${base.btns} ${styles.btns}`}>
        <button type="button" className={`${base.btn} ${base.sec}`} onClick={onBack}>
          Back
        </button>
        <button type="button" className={`${base.btn} ${base.pri}`} disabled={on.length === 0} onClick={() => onNext(people.filter((c) => on.includes(c.id)))}>
          {next}
        </button>
      </div>
    </>
  );
}
