'use client';

import { useState } from 'react';
import { groupNumber, type IsoDate } from '@caltracker/shared';
import { MEAL_PLAN_LIMITS } from '@caltracker/shared';
import { PainterCard } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import type { AssignClient } from '@/lib/meal-plans';
import { runsTo } from '@/lib/meal-plan-week';
import styles from './plans.module.css';

const WEEK_CHOICES = [1, 2, 3, 4] as const;
const RUN_CHOICES = [1, 2, 3, 4, 6, 8, 12, 26] as const;
const weeksWord = (n: number) => (n === 1 ? '1 week' : `${n} weeks`);

const ICONS = {
  name: 'M3.5 11.5V4.5h7l9.5 9.5-7 7-9.5-9.5zM8.7 7.7a1 1 0 1 1 0 2 1 1 0 0 1 0-2z',
  repeats: 'M17 3l4 4-4 4M21 7H7a4 4 0 0 0-4 4M7 21l-4-4 4-4M3 17h14a4 4 0 0 0 4-4',
  starts: 'M5 6h14v13H5zM5 10h14M9 4v4M15 4v4',
  runs: 'M12 7v5l3 2M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0',
  who: 'M12 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM5 20c.7-3.6 3.4-5.5 7-5.5s6.3 1.9 7 5.5',
} as const;
/** Decorative accent icon before a label (Version 24). The phone drops it on Repeats every, Starts and Runs for. */
const LabIcon = ({ k, phoneHides = false }: { k: keyof typeof ICONS; phoneHides?: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={cx(styles.labIcon, phoneHides && styles.labIconIpad)}><path d={ICONS[k]} /></svg>
);
/** "Priya Nair" -> "PN": first letters of the first and last name. */
const initials = (c: AssignClient) => {
  const w = (c.name || c.firstName).trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? '') + (w.length > 1 ? w[w.length - 1]![0] ?? '' : '')).toUpperCase();
};

export type PlanSettingsProps = {
  name: string;
  onName: (v: string) => void;
  cycle: number;
  onCycle: (n: number) => void;
  note: string;
  onNote: (v: string) => void;
  clients: readonly AssignClient[];
  pickedIds: readonly string[];
  onPick: (id: string) => void;
  onUnpick: (id: string) => void;
  /** Frame 21: shown right after a client is added to a template. */
  addedNote: string | null;
  /** Addendum 3 (f1 to f3): who is on a different plan now and loses it when this one is assigned. */
  otherPlansLine: string | null;
  startsOn: IsoDate;
  onStarts: (d: IsoDate) => void;
  runWeeks: number;
  onRunWeeks: (n: number) => void;
};

/** The plan settings card (Version 24): Name, Repeats every, then Starts and Runs for once a client is in For, and For. */
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Tue" (dow) or "22 Dec" for the Starts field, read from the yyyy-mm-dd text so no time zone shifts the day. */
function startsText(iso: string, dow: boolean): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return '';
  return dow ? (DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '') : `${d} ${MON[m - 1] ?? ''}`;
}

export function PlanSettingsCard(p: PlanSettingsProps) {
  const [typed, setTyped] = useState('');
  const [noteOpen, setNoteOpen] = useState(p.note !== '');
  const has = p.pickedIds.length > 0;
  const q = typed.trim().toLowerCase();
  const matches = q === '' ? [] : p.clients.filter((c) => c.name.toLowerCase().includes(q)).sort((a, b) => Number(p.pickedIds.includes(b.id)) - Number(p.pickedIds.includes(a.id)));
  const chosen = p.pickedIds.map((id) => p.clients.find((c) => c.id === id)).filter((c): c is AssignClient => c !== undefined);
  const pausedNames = chosen.filter((c) => c.paused === true).map((c) => c.firstName || c.name);
  return (
    <PainterCard variant="l1" className={cx(styles.block, styles.details)}>
      <div className={cx(styles.fields, has && styles.fields4)}>
        <label className={styles.field}>
          <span className={cx(styles.label, styles.labRow)}><LabIcon k="name" />Name</span>
          <input className={styles.input} value={p.name} maxLength={MEAL_PLAN_LIMITS.nameMax + 10} onChange={(e) => p.onName(e.target.value)} data-testid="plan-name" autoComplete="off" />
        </label>
        <label className={styles.field}>
          <span className={cx(styles.label, styles.labRow)}><LabIcon k="repeats" phoneHides />Repeats every</span>
          <select className={styles.select} value={p.cycle} onChange={(e) => p.onCycle(Number(e.target.value))} data-testid="plan-cycle">
            {WEEK_CHOICES.map((n) => <option key={n} value={n}>{weeksWord(n)}</option>)}
          </select>
        </label>
        {has ? (
          <>
            <label className={styles.field}>
              <span className={cx(styles.label, styles.labRow)}><LabIcon k="starts" phoneHides />Starts</span>
              <span className={styles.dateWrap}>
                <input className={cx(styles.input, styles.dateInput)} type="date" value={p.startsOn} onChange={(e) => p.onStarts(e.target.value)} data-testid="plan-starts" />
                <span className={styles.dateText} aria-hidden="true"><span className={styles.dateDow}>{startsText(p.startsOn, true)} </span>{startsText(p.startsOn, false)}</span>
              </span>
            </label>
            <label className={styles.field}>
              <span className={cx(styles.label, styles.labRow)}><LabIcon k="runs" phoneHides />Runs for</span>
              <select className={cx(styles.select, styles.runsFull)} value={p.runWeeks} onChange={(e) => p.onRunWeeks(Number(e.target.value))} data-testid="plan-runs">
                {RUN_CHOICES.map((n) => <option key={n} value={n}>{weeksWord(n)}</option>)}
              </select>
              {/* Phone (10a/10b): drawn short ("4 wk"); the screen-reader label stays in full ("4 weeks"). */}
              <select className={cx(styles.select, styles.runsShort)} value={p.runWeeks} onChange={(e) => p.onRunWeeks(Number(e.target.value))} aria-label="Runs for" data-testid="plan-runs-short">
                {RUN_CHOICES.map((n) => <option key={n} value={n} aria-label={weeksWord(n)}>{n === 1 ? '1 week' : `${n} wk`}</option>)}
              </select>
              {/* The end date sits inside the box where it fits, else on its own line (plans.module.css). */}
              <span className={styles.runsToRoom}>
                <span className={cx(styles.hint, styles.runsToIpad)} data-testid="plan-runs-to">to {runsTo(p.startsOn, p.runWeeks)}</span>
              </span>
            </label>
          </>
        ) : null}
      </div>

      {has ? <span className={cx(styles.hint, styles.runsToPhone)} data-testid="plan-runs-to-phone">Runs to {runsTo(p.startsOn, p.runWeeks)}</span> : null}

      <div className={styles.field}>
        <label className={cx(styles.label, styles.labRow)} htmlFor="plan-for"><LabIcon k="who" />For</label>
        <div className={styles.forBox}>
          {chosen.map((c) => (
            <span key={c.id} className={styles.forChip}>
              <span className={styles.forAv} aria-hidden="true">{initials(c)}</span>
              {c.firstName || c.name}
              <button type="button" className={styles.forX} aria-label={`Remove ${c.name}`} onClick={() => p.onUnpick(c.id)}>×</button>
            </span>
          ))}
          <span className={styles.forSearchGroup}><svg viewBox="0 0 24 24" aria-hidden="true" className={styles.forSearch}><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></svg><input id="plan-for" className={styles.forInput} value={typed} placeholder="Search clients" onChange={(e) => setTyped(e.target.value)} autoComplete="off" data-testid="plan-for" /></span>
        </div>
        <div className={styles.helpRow}>
          <span className={cx(styles.hint, styles.leaveHint)}>Leave empty to save as a template.</span>
          {noteOpen ? null : <button type="button" className={cx(styles.link, styles.noteAdd)} onClick={() => setNoteOpen(true)}>+ Note</button>}
        </div>
        {q !== '' ? (
          <ul className={styles.forList} aria-label="Clients">
            {matches.length === 0 ? <li className={cx(styles.hint, styles.noMatch)}>No clients match</li> : null}
            {matches.map((c) => (
              <li key={c.id}>
                <button type="button" className={cx(styles.forRow, p.pickedIds.includes(c.id) && styles.forRowOn)} data-testid="plan-for-match" aria-pressed={p.pickedIds.includes(c.id)} disabled={c.paused === true} onClick={() => { if (p.pickedIds.includes(c.id)) p.onUnpick(c.id); else p.onPick(c.id); setTyped(''); }}>
                  <span className={styles.forTick} aria-hidden="true">{p.pickedIds.includes(c.id) ? <svg viewBox="0 0 24 24"><path d="m6 12.5 4 4 8-9" /></svg> : null}</span>
                  <span className={styles.forAv} aria-hidden="true">{initials(c)}</span>
                  {c.paused ? (
                    <span className={styles.forStack}>
                      <span className={styles.forName}>{c.name}</span>
                      <span className={cx(styles.hint, styles.forMeta)}>Paused · can’t be assigned</span>
                    </span>
                  ) : (
                    <>
                      <span className={styles.forName}>{c.name}</span>
                      <span className={cx(styles.hint, styles.forMeta)}>{c.calories ? `Goal ${groupNumber(c.calories)} kcal` : 'No goal set'}</span>
                    </>
                  )}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {pausedNames.length > 0 ? <p className={cx(styles.hint, styles.noteTight)} data-testid="paused-line">{pausedNames.join(', ')}: Paused · can’t be assigned</p> : null}
        {p.addedNote ? <p className={cx(styles.hint, styles.noteTight, styles.noteOk)} data-testid="added-note"><span aria-hidden="true">✓ </span>{p.addedNote}</p> : null}
        {p.otherPlansLine ? <p className={cx(styles.hint, styles.noteTight)} data-testid="other-plans-line">{p.otherPlansLine}</p> : null}
      </div>

      {noteOpen ? (
        <label className={styles.field}>
          <span className={styles.label}>Note <span className={styles.optional}>(optional)</span></span>
          <textarea className={styles.textarea} rows={1} value={p.note} maxLength={MEAL_PLAN_LIMITS.noteMax + 10} onChange={(e) => p.onNote(e.target.value)} />
        </label>
      ) : null}
    </PainterCard>
  );
}
