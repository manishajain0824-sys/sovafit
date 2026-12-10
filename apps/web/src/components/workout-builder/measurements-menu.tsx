'use client';

import { MEASUREMENTS, MEASUREMENT_NAMES, canPickMeasurements, measurementSwapHint, measurementsLabel, measurementsOf } from '@caltracker/shared';
import type { Measurement, TrackingType } from '@caltracker/shared';
import styles from './builder.module.css';

type Props = {
  trackingType: TrackingType;
  exerciseName: string;
  onToggle: (m: Measurement) => void;
  /** The Rest checkbox: null when no set of the exercise has a rest (it goes straight on in a superset). */
  rest: boolean | null;
  onToggleRest: (on: boolean) => void;
  /** The group's id, so the ⋯ menu's "Change metrics" can move focus here. */
  id?: string;
};

export const CHIPS_HIGHLIGHT_MS = 1600;
const highlightTimers = new WeakMap<object, ReturnType<typeof setTimeout>>();

/**
 * Brings the chips group `id` into view (after the card has unfolded), moves focus to its first chip and flashes the
 * row so the coach sees where "Change metrics" went. Under reduced motion the flash is a still ring, not a pulse.
 */
export function focusMeasurementChips(id: string) {
  requestAnimationFrame(() =>
    setTimeout(() => {
      const group = document.getElementById(id);
      if (!group) return;
      const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      group.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
      group.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
      clearTimeout(highlightTimers.get(group));
      group.removeAttribute('data-highlight');
      void group.offsetWidth; // restart the animation when used twice in a row
      group.setAttribute('data-highlight', '');
      highlightTimers.set(group, setTimeout(() => group.removeAttribute('data-highlight'), CHIPS_HIGHLIGHT_MS));
    }, 0),
  );
}

/**
 * What an exercise measures, on every size (rulebook §9.5): one toggle chip each ("✓ Weight", "+ Time", "✓ Rest").
 * The set columns follow; the last one on can't be turned off. Distance goes with Weight only, so turning it on
 * replaces Reps and Time (and they replace it); the chip's hint says so. A cardio exercise keeps its kind, so it
 * offers only Rest.
 */
export function MeasurementChips({ trackingType, exerciseName, onToggle, rest, onToggleRest, id }: Props) {
  const pickable = canPickMeasurements(trackingType);
  const on = measurementsOf(trackingType) ?? [];
  const chip = (key: string, name: string, pressed: boolean, disabled: boolean, onClick: () => void, hint?: string | null) => (
    <button
      key={key}
      type="button"
      className={styles.measureChip}
      aria-pressed={pressed}
      aria-label={`${name} for ${exerciseName}`}
      title={disabled ? 'Pick at least one' : name === 'Rest' ? "Rest off: no rest column, and no rest on the client's phone after this exercise." : (hint ?? undefined)}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onClick}
    >
      <span aria-hidden="true">{pressed ? '✓' : '+'}</span> {name}
    </button>
  );
  return (
    <div id={id} role="group" aria-label={`Measurements for ${exerciseName}`} className={styles.measureChips}>
      {pickable
        ? MEASUREMENTS.map((m) => {
            const pressed = on.includes(m);
            return chip(m, MEASUREMENT_NAMES[m], pressed, pressed && on.length === 1, () => onToggle(m), measurementSwapHint(trackingType, m));
          })
        : <span className={styles.caption}>{measurementsLabel(trackingType)}</span>}
      {rest !== null ? chip('rest', 'Rest', rest, false, () => onToggleRest(!rest)) : null}
    </div>
  );
}
