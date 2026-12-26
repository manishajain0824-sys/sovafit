'use client';

import { useState } from 'react';
import { DAY_KIND_LABELS, SCAN_STALE_KG, SCAN_STALE_WEEKS, addDays, formatWeight, groupNumber, type BmrStale, type EnergyFlag, type IsoDate } from '@caltracker/shared';
import { Button, ButtonLink, Card, Chip, ErrorText, type FieldError } from '@/components/ui';
import { PillAction, SectionLabel } from '@/components/ui/painter-kit';
import { failureCode } from '@/lib/action-errors';
import { buildWeekView, parseFactor, type DayView, type EnergyData, type SessionView, type WeekView } from '@/lib/energy';
import { useAfterAction } from '@/lib/page-refresh';
import { saveBaseFactor } from './energy-actions';
import { stretchLine } from '@/lib/temp-goals';
import styles from './energy-card.module.css';

const kcal = (n: number) => `${groupNumber(Math.round(n))} kcal`;
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${groupNumber(Math.abs(Math.round(n)))} kcal`;
const dayLabel = (iso: IsoDate) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthOf = (iso: IsoDate) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
const dayOf = (iso: IsoDate) => Number(iso.slice(8, 10));
/** "7–13 Dec", or "30 Nov – 6 Dec" across a month end: short enough for one row with the week buttons on a phone. */
export const shortRange = (monday: IsoDate) => {
  const sunday = addDays(monday, 6);
  return monthOf(monday) === monthOf(sunday) ? `${dayOf(monday)}–${dayOf(sunday)} ${monthOf(sunday)}` : `${dayOf(monday)} ${monthOf(monday)} – ${dayOf(sunday)} ${monthOf(sunday)}`;
};
const daysWord = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
/** The days the totals count, e.g. "Mon 14 Dec to Thu 17 Dec (4 days)"; null before the week starts. */
const countedDays = (weekStart: IsoDate, e: WeekView['energy']) =>
  e.through === null ? null : e.through === weekStart ? `${dayLabel(weekStart)} (1 day)` : `${dayLabel(weekStart)} to ${dayLabel(e.through)} (${daysWord(e.days)})`;
/** Which days the totals cover: the days up to today, or the whole week once it is over. */
export const totalsLabel = (weekStart: IsoDate, e: WeekView['energy']) =>
  !e.soFar ? `Totals for the whole week (${daysWord(e.days)})` : `Totals so far: ${countedDays(weekStart, e) ?? 'the week has not started'}`;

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

/** What happened on the day, on one line under the date: the logged sessions, else what was planned. */
function DayActivity({ d, today }: { d: DayView; today: IsoDate }) {
  if (d.sessions.length > 0)
    return (
      <ul className={styles.sessions}>
        {d.sessions.map((s) => (
          <Session key={s.id} s={s} />
        ))}
      </ul>
    );
  if (d.scheduled.length === 0) return <p className={styles.dayNote}>No workout</p>;
  // Today is not over yet, so today's planned workout is not "not logged" (the week counts agree: missed = before today).
  if (d.date >= today) return <p className={styles.dayNote}>Planned: {d.scheduled.join(', ')}</p>;
  return (
    <p className={styles.dayNote}>
      {d.scheduled.join(', ')} · <span className={styles.notLogged}>Planned, not logged</span>
    </p>
  );
}

/** One day as two lines: date and chips over what happened, with what the body used and the food target on the right. */
function DayRow({ d, hasTarget, today }: { d: DayView; hasTarget: boolean; today: IsoDate }) {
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
        <DayActivity d={d} today={today} />
      </div>
      <div className={styles.dayNums}>
        {!d.isFuture ? (
          <span>
            <span className={styles.numLabel}>Used</span> <b>{d.total === null ? '—' : kcal(d.total)}</b>
            {d.burnCapped ? <span className={styles.muted}> (burn capped)</span> : null}
          </span>
        ) : null}
        {hasTarget ? (
          <span className={styles.target}>
            <span className={styles.numLabel}>Target</span> {d.targetKcal === null ? '—' : kcal(d.targetKcal)}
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
export function EnergyCard({ clientId, firstName, data, readOnly, initialWeekStart, onEditStretch }: { clientId: string; firstName: string; data: EnergyData; readOnly: boolean; initialWeekStart?: IsoDate; onEditStretch?: (id: string) => void }) {
  // The temporary calorie weeks running now, else the next ones; nothing once they are over.
  const stretch = data.temps.filter((t) => t.endsOn >= data.today).sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0] ?? null;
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
        What {name.toLowerCase() === 'the client' ? 'the client' : name} planned and did each week, an estimate of what the body used, and each day’s food target. It never changes the targets by itself.
      </p>
      {stretch ? (
        <div className={styles.stretch} data-testid="energy-stretch">
          <b>{stretchLine(stretch)}</b>
          {!readOnly && onEditStretch ? (
            <button type="button" aria-label={`Edit ${stretchLine(stretch)}`} onClick={() => onEditStretch(stretch.id)} data-testid="energy-stretch-edit">
              Edit
            </button>
          ) : null}
        </div>
      ) : null}

      <div className={styles.picker} role="group" aria-label="Week">
        <PillAction aria-label="Previous week" disabled={idx === 0} onClick={() => setIdx(idx - 1)}>
          ‹ Earlier
        </PillAction>
        <span className={styles.pickerLabel} aria-live="polite">
          <b>{shortRange(weekStart)}</b>
          <span className={styles.muted}>{idx === lastIdx ? 'This week' : idx === lastIdx - 1 ? 'Last week' : `${lastIdx - idx} weeks ago`}</span>
        </span>
        <PillAction aria-label="Next week" disabled={idx === lastIdx} onClick={() => setIdx(idx + 1)}>
          Later ›
        </PillAction>
      </div>

      <section className={styles.section} aria-label="Week summary">
        <div className={styles.headline} data-testid="energy-headline">
          {v.balanceKcal !== null ? (
            <>
              <b className={styles.big} data-testid="energy-balance">
                {signed(v.balanceKcal)}
              </b>
              <span>Food target {v.balanceKcal < 0 ? 'under what the body used' : v.balanceKcal > 0 ? 'over what the body used' : 'even with what the body used'}</span>
            </>
          ) : v.energy.days > 0 && v.energy.missingBmrDays === 0 ? (
            <>
              <b className={styles.big}>{kcal(v.energy.total)}</b>
              <span>Body used</span>
            </>
          ) : (
            <span>No energy estimate for this week yet</span>
          )}
          {v.energy.days > 0 ? <span className={styles.muted}>{v.energy.soFar ? `So far: ${countedDays(weekStart, v.energy)}` : `Whole week (${daysWord(v.energy.days)})`}</span> : null}
        </div>
        <p className={styles.counts} data-testid="energy-counts">
          <b>
            {v.plan.done} of {v.plan.planned}
          </b>{' '}
          planned workout days done · {v.plan.extra} extra · {v.plan.missed} not logged · 4-week average {Math.round(v.avgDone4w * 10) / 10} days
        </p>
        {v.pattern === 'zigzag' ? (
          <p className={styles.muted} data-testid="energy-plan-note">
            {v.highDaysFollowSchedule ? 'Higher days follow the scheduled workouts this week.' : 'Higher days stay on the weekdays set in the weekly plan.'}
          </p>
        ) : null}
      </section>

      <section className={styles.section} aria-labelledby="energy-days">
        <SectionLabel as="h3" id="energy-days">
          Days
        </SectionLabel>
        <ul className={styles.days}>
          {v.days.map((d) => (
            <DayRow key={d.date} d={d} hasTarget={v.hasTarget} today={data.today} />
          ))}
        </ul>
      </section>

      <section className={styles.section} aria-labelledby="energy-totals-heading">
        <SectionLabel as="h3" id="energy-totals-heading">
          {totalsLabel(weekStart, v.energy)}
        </SectionLabel>
        <dl className={styles.totals} data-testid="energy-totals">
          <div>
            <dt>Everyday base</dt>
            <dd>{v.energy.missingBmrDays > 0 ? '—' : kcal(v.energy.base)}</dd>
          </div>
          <div>
            <dt>Workout burn</dt>
            <dd>{kcal(v.energy.burn)}</dd>
          </div>
          <div className={styles.sum}>
            <dt>Body used</dt>
            <dd>{v.energy.missingBmrDays > 0 ? '—' : kcal(v.energy.total)}</dd>
          </div>
          {v.targetKcal !== null ? (
            <div>
              <dt>Food target</dt>
              <dd>{kcal(v.targetKcal)}</dd>
            </div>
          ) : null}
        </dl>
        {!v.hasTarget ? <p className={styles.muted}>No daily goal yet, so there is no food target to compare with. Use the Calculator to set one.</p> : null}
        <div className={styles.source} data-testid="energy-source">
          <Chip tone={chip.tone} wrap phSafe>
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
      </section>

      {!readOnly ? (
        <section className={`${styles.section} ${styles.factor}`} aria-label="Base factor setting">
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
        </section>
      ) : null}
    </Card>
  );
}
