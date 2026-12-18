'use client';

import { useState } from 'react';
import { DAY_KIND_LABELS, SCAN_STALE_KG, SCAN_STALE_WEEKS, addDays, formatWeight, groupNumber, type BmrStale, type EnergyFlag, type IsoDate } from '@caltracker/shared';
import { Button, ButtonLink, Card, Chip, ErrorText, type FieldError } from '@/components/ui';
import { PillAction } from '@/components/ui/painter-kit';
import { failureCode } from '@/lib/action-errors';
import { buildWeekView, parseFactor, type DayView, type EnergyData, type SessionView, type WeekView } from '@/lib/energy';
import { useAfterAction } from '@/lib/page-refresh';
import { saveBaseFactor } from './energy-actions';
import styles from './energy-card.module.css';

const kcal = (n: number) => `${groupNumber(Math.round(n))} kcal`;
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${groupNumber(Math.abs(Math.round(n)))} kcal`;
const dayLabel = (iso: IsoDate) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const rangeLabel = (monday: IsoDate) => `${dayLabel(monday)} to ${dayLabel(addDays(monday, 6))}`;

export const FLAG_TEXT: Record<EnergyFlag, string> = { effort_not_given: 'Effort not given, counted as Good', time_estimated: 'Time estimated' };
export const staleText = (units: EnergyData['units']): Record<BmrStale, string> => ({
  scan_old: `The scan is more than ${SCAN_STALE_WEEKS} weeks old`,
  scan_weight_moved: `Weight has moved more than ${formatWeight(SCAN_STALE_KG, units)} since the scan`,
});

/** The source chip's words and whether a warning goes with it. */
export function bmrChip(v: WeekView, units: EnergyData['units']): { label: string; tone: 'success' | 'neutral' | 'warning'; warnings: string[] } {
  const warnings = v.bmr.stale.map((s) => staleText(units)[s]);
  switch (v.bmr.source) {
    case 'inbody':
      return { label: 'Resting energy from the InBody scan', tone: 'success', warnings };
    case 'katch':
      return { label: 'Resting energy from a formula (lean mass)', tone: warnings.length ? 'warning' : 'neutral', warnings };
    case 'mifflin':
      return { label: 'Resting energy from a formula (weight and height)', tone: warnings.length ? 'warning' : 'neutral', warnings };
    default:
      return { label: 'No resting energy yet', tone: 'warning', warnings: ['Add a weigh-in, a scan or a calculation with height and age.'] };
  }
}

function Session({ s }: { s: SessionView }) {
  return (
    <li className={styles.session}>
      <span className={styles.sessionName}>{s.name}</span>
      <span className={styles.sessionFacts}>
        {s.minutes} min · {s.effort ?? 'Effort not given'} · est. {kcal(s.kcal)}
        {s.capped ? ' (capped)' : ''}
      </span>
      {s.flags.map((f) => (
        <Chip key={f} tone="neutral" phSafe>
          {FLAG_TEXT[f]}
        </Chip>
      ))}
    </li>
  );
}

function DayRow({ d, hasBase }: { d: DayView; hasBase: boolean }) {
  const extra = d.sessions.length > 0 && d.scheduled.length === 0;
  return (
    <li className={styles.day} data-date={d.date} data-future={d.isFuture ? '' : undefined}>
      <div className={styles.dayHead}>
        <b className={styles.dayName}>{dayLabel(d.date)}</b>
        {d.kind && d.kind !== 'standard' ? (
          <Chip tone={d.kind === 'higher' ? 'info' : 'neutral'} phSafe>
            {DAY_KIND_LABELS[d.kind]}
          </Chip>
        ) : null}
        {extra ? (
          <Chip tone="warning" phSafe>
            Extra workout
          </Chip>
        ) : null}
      </div>
      <div className={styles.dayBody}>
        {d.scheduled.length > 0 ? <p className={styles.planned}>Planned: {d.scheduled.join(', ')}</p> : null}
        {d.sessions.length > 0 ? (
          <ul className={styles.sessions}>
            {d.sessions.map((s) => (
              <Session key={s.id} s={s} />
            ))}
          </ul>
        ) : d.scheduled.length > 0 && !d.isFuture ? (
          <p className={styles.muted}>Planned, not logged</p>
        ) : null}
      </div>
      <div className={styles.dayNums}>
        <span>
          <span className={styles.numLabel}>Uses</span>
          <b>{d.total === null ? '—' : kcal(d.total)}</b>
          {d.base !== null ? (
            <span className={styles.muted}>
              {' '}
              {groupNumber(d.base)} + {groupNumber(d.burn)} burn{d.burnCapped ? ' (capped)' : ''}
            </span>
          ) : null}
        </span>
        {hasBase ? (
          <span>
            <span className={styles.numLabel}>Target</span>
            <b>{d.targetKcal === null ? '—' : kcal(d.targetKcal)}</b>
          </span>
        ) : null}
      </div>
    </li>
  );
}

/**
 * Client profile > Nutrition > Energy (energy loop E4, coach only). A week of what the client planned and did, the
 * estimated workout burn and resting energy next to each day's food target, and the week's balance. Estimates (about
 * +-30%) from published data; nothing here changes the client's targets. The one thing the coach can change is the base
 * activity factor. All figures come from the shared functions through lib/energy.ts.
 */
export function EnergyCard({ clientId, firstName, data, readOnly, initialWeekStart }: { clientId: string; firstName: string; data: EnergyData; readOnly: boolean; initialWeekStart?: IsoDate }) {
  const after = useAfterAction();
  const lastIdx = data.weekStarts.length - 1;
  const startIdx = initialWeekStart ? Math.max(0, data.weekStarts.indexOf(initialWeekStart)) : lastIdx;
  const [idx, setIdx] = useState(startIdx);
  const [factorText, setFactorText] = useState(data.baseFactor.toFixed(2));
  const [pending, setPending] = useState<'save' | 'reset' | null>(null);
  const [error, setError] = useState<FieldError | null>(null);
  const weekStart = data.weekStarts[idx] as IsoDate;
  const v = buildWeekView(data, weekStart);
  const chip = bmrChip(v, data.units);
  const name = firstName || 'The client';
  const parsed = parseFactor(factorText);

  async function save(value: number | null) {
    setPending(value === null ? 'reset' : 'save');
    setError(null);
    try {
      const r = await saveBaseFactor(clientId, value);
      if (!r.ok) setError({ code: r.code });
      else if (value === null) setFactorText('1.20');
      await after();
    } catch (e) {
      setError({ code: failureCode(e, 'energy_factor_failed') });
    } finally {
      setPending(null);
    }
  }

  return (
    <Card className={styles.card} data-testid="energy-card" aria-labelledby="energy-heading">
      <div className={styles.head}>
        <h2 id="energy-heading" className={styles.heading}>
          Energy
        </h2>
        <Chip tone="neutral" phSafe>
          Estimated, about ±30%
        </Chip>
        <span className={styles.spacer} />
        {!readOnly ? (
          <>
            <ButtonLink href={`/calculators/macros?client=${clientId}`} variant="secondary" size="compact" phSafe>
              Calculator
            </ButtonLink>
            <ButtonLink href="#week-plan" variant="secondary" size="compact" phSafe>
              Week plan
            </ButtonLink>
          </>
        ) : null}
      </div>
      <p className={styles.muted}>
        What {name.toLowerCase() === 'the client' ? 'the client' : name} planned and did this week, an estimate of what the body used, and each day’s food target. It never changes the targets by itself.
      </p>

      <div className={styles.picker} role="group" aria-label="Week">
        <PillAction aria-label="Previous week" disabled={idx === 0} onClick={() => setIdx(idx - 1)}>
          ‹ Earlier
        </PillAction>
        <b className={styles.pickerLabel} aria-live="polite">
          {rangeLabel(weekStart)}
        </b>
        <PillAction aria-label="Next week" disabled={idx === lastIdx} onClick={() => setIdx(idx + 1)}>
          Later ›
        </PillAction>
      </div>

      <p className={styles.counts} data-testid="energy-counts">
        <b>
          {v.plan.done} of {v.plan.planned}
        </b>{' '}
        planned workout days done · {v.plan.extra} extra · {v.plan.missed} not logged · 4-week average {Math.round(v.avgDone4w * 10) / 10} days
      </p>

      <ul className={styles.days}>
        {v.days.map((d) => (
          <DayRow key={d.date} d={d} hasBase={v.hasBase} />
        ))}
      </ul>

      <div className={styles.totals} data-testid="energy-totals">
        <div>
          <span className={styles.numLabel}>Everyday base</span>
          <b>{v.energy.missingBmrDays > 0 ? '—' : kcal(v.energy.base)}</b>
        </div>
        <div>
          <span className={styles.numLabel}>Workout burn</span>
          <b>{kcal(v.energy.burn)}</b>
        </div>
        <div>
          <span className={styles.numLabel}>Body uses{v.energy.soFar ? ' so far' : ''}</span>
          <b>{v.energy.missingBmrDays > 0 ? '—' : kcal(v.energy.total)}</b>
        </div>
        {v.targetKcal !== null ? (
          <div>
            <span className={styles.numLabel}>Food target{v.energy.soFar ? ' so far' : ''}</span>
            <b>{kcal(v.targetKcal)}</b>
          </div>
        ) : null}
        {v.balanceKcal !== null ? (
          <div>
            <span className={styles.numLabel}>Balance</span>
            <b data-testid="energy-balance">{signed(v.balanceKcal)}</b>
            <span className={styles.muted}>{v.balanceKcal < 0 ? 'under what the body used' : v.balanceKcal > 0 ? 'over what the body used' : 'even'}</span>
          </div>
        ) : null}
      </div>
      {!v.hasBase ? <p className={styles.muted}>No daily goal yet, so there is no food target to compare with. Use the Calculator to set one.</p> : null}
      {v.pattern === 'zigzag' ? (
        <p className={styles.muted} data-testid="energy-plan-note">
          {v.highDaysFollowSchedule ? 'Higher days follow the scheduled workouts this week.' : 'Higher days stay on the weekdays set in the weekly plan.'}
        </p>
      ) : null}

      <div className={styles.source} data-testid="energy-source">
        <Chip tone={chip.tone} phSafe>
          {chip.label}
          {v.bmr.kcal !== null ? `: ${kcal(v.bmr.kcal)} a day` : ''}
        </Chip>
        {v.weightKg !== null ? <span className={styles.muted}>Weight used {formatWeight(v.weightKg, data.units)}</span> : null}
      </div>
      {chip.warnings.map((w) => (
        <p key={w} className={styles.warning} role="note">
          <span aria-hidden="true">⚠ </span>
          {w}. {v.bmr.source === 'none' ? '' : 'Using a formula until there is a new scan.'}
        </p>
      ))}

      {!readOnly ? (
        <div className={styles.factor}>
          <label className={styles.factorLabel} htmlFor="energy-factor">
            Base factor
          </label>
          <input
            id="energy-factor"
            className={styles.factorInput}
            inputMode="decimal"
            value={factorText}
            onChange={(e) => setFactorText(e.target.value)}
            aria-invalid={parsed === null}
            aria-describedby="energy-factor-hint"
          />
          <Button variant="secondary" size="compact" pending={pending === 'save'} disabled={pending !== null || parsed === null || parsed === data.baseFactor} onClick={() => parsed !== null && void save(parsed)} phSafe>
            Save
          </Button>
          {!data.factorIsDefault ? (
            <Button variant="quiet" size="compact" pending={pending === 'reset'} disabled={pending !== null} onClick={() => void save(null)} phSafe>
              Use 1.20
            </Button>
          ) : null}
          <p id="energy-factor-hint" className={styles.muted}>
            Resting energy × this number is the everyday base, before workouts. 1.20 suits a desk day; 1.10 to 1.60 allowed.
          </p>
          {parsed === null ? <p className={styles.muted}>Use a number from 1.10 to 1.60.</p> : null}
          {error ? <ErrorText code={error.code} /> : null}
        </div>
      ) : null}
    </Card>
  );
}
