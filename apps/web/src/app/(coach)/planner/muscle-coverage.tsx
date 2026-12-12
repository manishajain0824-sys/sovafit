'use client';

import { useState, useSyncExternalStore } from 'react';
import {
  COVERAGE_GROUP_NAMES,
  FIGURE_MUSCLES,
  coverageGroupOf,
  coverageGroupRegions,
  type BodyView,
  type CoverageGroupId,
  type CoverageHit,
  type ProgramAnalytics,
} from '@caltracker/shared';
import { BodyMap } from '@/components/body-map/body-map';
import type { RegionStates } from '@/components/body-map/state';
import { cx } from '@/components/ui/cx';
import { ScopeChip } from './program-overview';
import styles from './muscle-coverage.module.css';

export const ANATOMY_KEY = 'planner-anatomy';

/** The saved Show / Hide Anatomy choice (default: shown). Storage can be blocked, so every access is guarded. */
export function readAnatomyPref(): boolean {
  try {
    return window.localStorage.getItem(ANATOMY_KEY) !== 'off';
  } catch {
    return true;
  }
}
// Blocked storage: the choice still works for this visit (kept in memory).
let memory: boolean | null = null;
const listeners = new Set<() => void>();
const anatomyNow = () => memory ?? readAnatomyPref();
function writeAnatomyPref(on: boolean) {
  memory = on;
  try {
    window.localStorage.setItem(ANATOMY_KEY, on ? 'on' : 'off');
  } catch {
    // see above
  }
  for (const l of listeners) l();
}
/** The Show / Hide Anatomy choice and its setter (the toolbar's Options menu). The server and first client render agree (shown). */
export function useAnatomyPref(): [boolean, (on: boolean) => void] {
  return [useSyncExternalStore(subscribe, anatomyNow, () => true), writeAnatomyPref];
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** Per-region paint for the body map: every region of a targeted group covered, every other group's missing. */
export function coverageStates(analytics: ProgramAnalytics): RegionStates {
  const states: RegionStates = {};
  for (const g of analytics.groups) for (const id of coverageGroupRegions(g.id)) states[id] = g.targeted ? 'covered' : 'missing';
  return states;
}

/** A muscle's exercises grouped by workout (first seen first), Primary before Secondary inside each. Nothing is dropped. */
export function groupByWorkout(hits: CoverageHit[]) {
  const groups = new Map<string, { workoutId: string; workoutName: string; hits: CoverageHit[] }>();
  for (const h of hits) {
    const g = groups.get(h.workoutId) ?? { workoutId: h.workoutId, workoutName: h.workoutName, hits: [] };
    g.hits.push(h);
    groups.set(h.workoutId, g);
  }
  return [...groups.values()].map((g) => ({ ...g, hits: [...g.hits.filter((h) => h.role === 'primary'), ...g.hits.filter((h) => h.role !== 'primary')] }));
}

const VIEWS: { view: BodyView; label: string }[] = [
  { view: 'front', label: 'Front of body' },
  { view: 'back', label: 'Back of body' },
];

/**
 * Muscle Coverage: front and back figures (green = at least one exercise targets it, red = none), a Targeted and a
 * Missing list from the same analytics result, a Show / Hide Anatomy toggle, and the exercises behind a selected
 * region. A Missing row offers a shortcut to the exercise library for that muscle.
 */
export function MuscleCoverage({
  analytics,
  scopeLabel,
  onAddFor,
  dayOf,
}: {
  analytics: ProgramAnalytics;
  scopeLabel: string;
  /** Missing -> library: open the picker for this group. */
  onAddFor: (group: CoverageGroupId) => void;
  /** "Day 3" for a workout on a day of the shown week; null when it has none (picked workouts, full program). */
  dayOf?: (workoutId: string) => string | null;
}) {
  // The server and first client render agree (shown); the saved choice applies right after hydration.
  const [anatomy, setAnatomy] = useAnatomyPref();
  const [selected, setSelected] = useState<CoverageGroupId | null>(null);

  const states = coverageStates(analytics);
  const byId = new Map(analytics.groups.map((g) => [g.id, g]));
  const sel = selected ? byId.get(selected) : undefined;
  const pick = (g: CoverageGroupId) => setSelected((cur) => (cur === g ? null : g));

  const selectedOn = (view: BodyView) => {
    if (!selected) return null;
    const id = coverageGroupRegions(selected).find((r) => r in FIGURE_MUSCLES[view]);
    return id ? { id, side: 'both' as const } : null;
  };

  const row = (id: CoverageGroupId, missing: boolean) => {
    const g = byId.get(id)!;
    return (
      <li key={id} className={styles.row}>
        <button
          type="button"
          className={cx(styles.rowMain, selected === id && styles.rowOn)}
          aria-pressed={selected === id}
          data-testid={`cov-${id}`}
          onClick={() => pick(id)}
        >
          <span className={styles.mark} data-kind={missing ? 'missing' : 'covered'} aria-hidden="true">
            {missing ? '✕' : '✓'}
          </span>
          <span className={styles.rowName}>{COVERAGE_GROUP_NAMES[id]}</span>
          {missing ? null : <span className={styles.rowCount}>{g.hits.length}</span>}
        </button>
        {missing ? (
          <button
            type="button"
            className={styles.addBtn}
            aria-label={`Add an exercise for ${COVERAGE_GROUP_NAMES[id]}`}
            data-testid={`cov-add-${id}`}
            onClick={() => onAddFor(id)}
          >
            Add exercise
          </button>
        ) : null}
      </li>
    );
  };

  return (
    <section className={styles.coverage} aria-labelledby="planner-coverage-h">
      <header className={styles.head}>
        <h2 id="planner-coverage-h" className={styles.title}>
          Muscle Coverage
        </h2>
        <button
          type="button"
          className={styles.toggle}
          aria-pressed={anatomy}
          data-testid="cov-toggle"
          onClick={() => setAnatomy(!anatomy)}
        >
          {anatomy ? 'Hide anatomy' : 'Show anatomy'}
        </button>
        <ScopeChip label={scopeLabel} />
      </header>

      <div className={cx(styles.body, !anatomy && styles.noAnatomy)}>
        {anatomy ? (
          <div className={styles.figures} data-testid="cov-figures">
            {VIEWS.map(({ view, label }) => (
              <figure key={view} className={styles.figure}>
                <BodyMap
                  view={view}
                  label={label}
                  size="large"
                  states={states}
                  selected={selectedOn(view)}
                  showSides={false}
                  onSelect={(id) => {
                    const g = coverageGroupOf(id);
                    if (g) pick(g);
                  }}
                />
                <figcaption className={styles.figCaption}>{view === 'front' ? 'Front' : 'Back'}</figcaption>
              </figure>
            ))}
          </div>
        ) : null}

        <div className={styles.lists}>
          <div className={styles.listBox}>
            <h3 className={styles.subtitle}>
              Targeted <span className={styles.count}>{analytics.coverage.targeted.length}</span>
            </h3>
            {analytics.coverage.targeted.length === 0 ? (
              <p className={styles.empty}>Nothing targeted yet.</p>
            ) : (
              <ul className={styles.list} aria-label="Targeted muscles" data-testid="cov-targeted">
                {analytics.coverage.targeted.map((id) => row(id, false))}
              </ul>
            )}
          </div>
          <div className={styles.listBox}>
            <h3 className={styles.subtitle}>
              Missing <span className={styles.count}>{analytics.coverage.missing.length}</span>
            </h3>
            {analytics.coverage.missing.length === 0 ? (
              <p className={styles.empty}>Every muscle group is targeted.</p>
            ) : (
              <ul className={styles.list} aria-label="Missing muscles" data-testid="cov-missing">
                {analytics.coverage.missing.map((id) => row(id, true))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {sel ? (
        <div className={styles.popover} role="region" aria-label={`${COVERAGE_GROUP_NAMES[sel.id]} exercises`} data-testid="cov-popover">
          <div className={styles.popHead}>
            <strong className={styles.popTitle}>{COVERAGE_GROUP_NAMES[sel.id]}</strong>
            <span className={styles.popCount}>{sel.hits.length} {sel.hits.length === 1 ? 'exercise' : 'exercises'}</span>
            <button type="button" className={styles.popClose} aria-label="Close" onClick={() => setSelected(null)}>
              ✕
            </button>
          </div>
          {sel.hits.length === 0 ? (
            <p className={styles.empty}>No exercise targets this yet.</p>
          ) : (
            <div className={styles.days}>
              {groupByWorkout(sel.hits).map((g) => {
                const day = dayOf?.(g.workoutId) ?? null;
                return (
                  <section key={g.workoutId} className={styles.day} aria-label={day ? `${day}, ${g.workoutName}` : g.workoutName}>
                    <h4 className={styles.dayHead}>
                      <strong>{day ?? g.workoutName}</strong>
                      {day ? <span className={styles.dayName}> · {g.workoutName}</span> : null}
                    </h4>
                    <ul className={styles.popList}>
                      {g.hits.map((h) => (
                        <li key={h.exerciseId} className={styles.hit}>
                          <span className={styles.hitName}>{h.exerciseName}</span>
                          <span className={styles.role} data-role={h.role}>
                            {h.role}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
