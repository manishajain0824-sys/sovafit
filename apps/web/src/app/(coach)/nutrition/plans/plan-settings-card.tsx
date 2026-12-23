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
  startsOn: IsoDate;
  onStarts: (d: IsoDate) => void;
  runWeeks: number;
  onRunWeeks: (n: number) => void;
};

/** The plan settings card (Version 24): Name, Repeats every, then Starts and Runs for once a client is in For, and For. */
export function PlanSettingsCard(p: PlanSettingsProps) {
  const [typed, setTyped] = useState('');
  const [noteOpen, setNoteOpen] = useState(p.note !== '');
  const has = p.pickedIds.length > 0;
  const q = typed.trim().toLowerCase();
  const matches = q === '' ? [] : p.clients.filter((c) => !p.pickedIds.includes(c.id) && c.name.toLowerCase().includes(q));
  const chosen = p.pickedIds.map((id) => p.clients.find((c) => c.id === id)).filter((c): c is AssignClient => c !== undefined);
  return (
    <PainterCard variant="l1" className={cx(styles.block, styles.details)}>
      <div className={cx(styles.fields, has && styles.fields4)}>
        <label className={styles.field}>
          <span className={styles.label}>Name</span>
          <input className={styles.input} value={p.name} maxLength={MEAL_PLAN_LIMITS.nameMax + 10} onChange={(e) => p.onName(e.target.value)} data-testid="plan-name" autoComplete="off" />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Repeats every</span>
          <select className={styles.select} value={p.cycle} onChange={(e) => p.onCycle(Number(e.target.value))} data-testid="plan-cycle">
            {WEEK_CHOICES.map((n) => <option key={n} value={n}>{weeksWord(n)}</option>)}
          </select>
        </label>
        {has ? (
          <>
            <label className={styles.field}>
              <span className={styles.label}>Starts</span>
              <input className={styles.input} type="date" value={p.startsOn} onChange={(e) => p.onStarts(e.target.value)} data-testid="plan-starts" />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>Runs for</span>
              <select className={cx(styles.select, styles.runsFull)} value={p.runWeeks} onChange={(e) => p.onRunWeeks(Number(e.target.value))} data-testid="plan-runs">
                {RUN_CHOICES.map((n) => <option key={n} value={n}>{weeksWord(n)}</option>)}
              </select>
              {/* Phone (10a/10b): drawn short ("4 wk"); the screen-reader label stays in full ("4 weeks"). */}
              <select className={cx(styles.select, styles.runsShort)} value={p.runWeeks} onChange={(e) => p.onRunWeeks(Number(e.target.value))} aria-label="Runs for" data-testid="plan-runs-short">
                {RUN_CHOICES.map((n) => <option key={n} value={n} aria-label={weeksWord(n)}>{n === 1 ? '1 week' : `${n} wk`}</option>)}
              </select>
              <span className={cx(styles.hint, styles.runsToIpad)} data-testid="plan-runs-to">to {runsTo(p.startsOn, p.runWeeks)}</span>
            </label>
          </>
        ) : null}
      </div>

      {has ? <span className={cx(styles.hint, styles.runsToPhone)} data-testid="plan-runs-to-phone">Runs to {runsTo(p.startsOn, p.runWeeks)}</span> : null}

      <div className={styles.field}>
        <label className={styles.label} htmlFor="plan-for">For</label>
        <div className={styles.forBox}>
          {chosen.map((c) => (
            <span key={c.id} className={styles.forChip}>
              {c.firstName || c.name}
              <button type="button" className={styles.forX} aria-label={`Remove ${c.name}`} onClick={() => p.onUnpick(c.id)}>×</button>
            </span>
          ))}
          <input id="plan-for" className={styles.forInput} value={typed} placeholder="Search clients" onChange={(e) => setTyped(e.target.value)} autoComplete="off" data-testid="plan-for" />
        </div>
        {q !== '' ? (
          <ul className={styles.forList} aria-label="Clients">
            {matches.length === 0 ? <li className={styles.hint}>No clients match</li> : null}
            {matches.map((c) => (
              <li key={c.id}>
                <button type="button" className={styles.forRow} data-testid="plan-for-match" onClick={() => { p.onPick(c.id); setTyped(''); }}>
                  <span>{c.name}</span>
                  <span className={styles.hint}>{c.calories ? `Goal ${groupNumber(c.calories)} kcal` : 'No goal set'}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {p.addedNote ? <p className={cx(styles.msg, styles.msgNote)} data-testid="added-note">{p.addedNote}</p> : null}
        <div className={styles.helpRow}>
          <span className={styles.hint}>Leave empty to save as a template.</span>
          {noteOpen ? null : <button type="button" className={styles.link} onClick={() => setNoteOpen(true)}>+ Note</button>}
        </div>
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
