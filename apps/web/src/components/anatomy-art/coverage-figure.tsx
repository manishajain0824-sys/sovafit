'use client';

import { useId, type KeyboardEvent } from 'react';
import { COVERAGE_GROUP_NAMES, pathCentre, type BodyView, type CoverageGroupId } from '@caltracker/shared';
import { cx } from '@/components/ui/cx';
import { BACK_MUSCLE_PATHS, BODY_SILHOUETTES, FRONT_MUSCLE_PATHS, MUSCLE_MAP_VIEWBOX, type MovekitMuscle } from './movekit-paths';
import styles from './coverage-figure.module.css';

/** What a group shows: covered (an exercise targets it) or missing. Covered also gets an outline and a tick (a second cue besides colour). */
export type GroupState = 'covered' | 'missing';

/**
 * MoveKit muscle -> our coverage group. Tibialis (the shin) belongs to no group: it is drawn neutral and is not a button.
 * Left and right are one shape set, so a group lights both sides.
 */
export const GROUP_OF_MUSCLE: Readonly<Partial<Record<MovekitMuscle, CoverageGroupId>>> = {
  Chest: 'chest',
  Back: 'back',
  Shoulders: 'shoulders',
  Neck: 'traps',
  Trapezius: 'traps',
  Biceps: 'biceps',
  Triceps: 'triceps',
  Forearms: 'forearms',
  Core: 'core',
  'Lower Back': 'lower_back',
  Glutes: 'glutes',
  Quadriceps: 'quads',
  Hamstrings: 'hamstrings',
  Adductors: 'hips',
  Calves: 'calves',
};

const ART: Record<BodyView, Readonly<Partial<Record<MovekitMuscle, readonly string[]>>>> = { front: FRONT_MUSCLE_PATHS, back: BACK_MUSCLE_PATHS };

/** The paths of each group on one view (a group with none on this view is left out); neutral = muscles in no group. */
export function figureShapes(view: BodyView): { groups: Map<CoverageGroupId, string[]>; neutral: string[] } {
  const groups = new Map<CoverageGroupId, string[]>();
  const neutral: string[] = [];
  for (const [name, paths] of Object.entries(ART[view]) as [MovekitMuscle, readonly string[]][]) {
    const g = GROUP_OF_MUSCLE[name];
    if (!g) neutral.push(...paths);
    else groups.set(g, [...(groups.get(g) ?? []), ...paths]);
  }
  return { groups, neutral };
}

const fillOf = (s: GroupState | undefined) =>
  s === 'covered' ? 'color-mix(in srgb, var(--ct-success) 62%, var(--ct-map-skin))' : s === 'missing' ? 'color-mix(in srgb, var(--ct-error) 62%, var(--ct-map-skin))' : 'var(--ct-map-region)';

/**
 * The Planner's anatomy figure (front or back): MoveKit's body art, one button per coverage group. Green = covered,
 * red = missing; a group is named for screen readers ("Chest, covered"). Tapping or Enter / Space picks the group.
 */
export function CoverageFigure({
  view,
  label,
  states,
  selected,
  onPick,
}: {
  view: BodyView;
  /** Names the figure for screen readers ("Front of body"). */
  label: string;
  states: Readonly<Partial<Record<CoverageGroupId, GroupState>>>;
  selected: CoverageGroupId | null;
  onPick: (group: CoverageGroupId) => void;
}) {
  const { groups, neutral } = figureShapes(view);
  const sil = BODY_SILHOUETTES[view];
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const all = [...[...groups.values()].flat(), ...neutral];
  const onKey = (e: KeyboardEvent<SVGGElement>, g: CoverageGroupId) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onPick(g);
    }
  };
  return (
    <svg viewBox={MUSCLE_MAP_VIEWBOX} className={styles.figure} role="group" aria-label={label} data-view={view}>
      <defs>
        {/* Volume: light from the upper left, one gradient laid over each muscle's own box. */}
        <radialGradient id={`v${uid}`} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="white" stopOpacity="1" />
          <stop offset="0.45" stopColor="white" stopOpacity="0" />
          <stop offset="1" stopColor="black" stopOpacity="1" />
        </radialGradient>
        <pattern id={`f${uid}`} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(70)">
          <rect width="0.7" height="3" fill="black" />
        </pattern>
        <filter id={`b${uid}`} x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="1.4" />
        </filter>
        <clipPath id={`c${uid}`}>
          {all.map((d) => (
            <path key={d} d={d} />
          ))}
        </clipPath>
      </defs>
      <g aria-hidden="true">
        <path d={sil.body} className={styles.body} />
        <path d={sil.head} className={styles.body} />
        {sil.ears.map((d) => (
          <path key={d} d={d} className={styles.body} />
        ))}
        {neutral.map((d) => (
          <path key={d} d={d} className={styles.neutral} />
        ))}
      </g>
      {[...groups].map(([g, paths]) => {
        const state = states[g];
        const on = selected === g;
        return (
          <g
            key={g}
            role="button"
            tabIndex={0}
            aria-pressed={on}
            aria-label={`${COVERAGE_GROUP_NAMES[g]}, ${state === 'covered' ? 'covered' : 'missing'}`}
            data-region={g}
            data-state={state ?? 'none'}
            className={cx(styles.group, on && styles.on)}
            onClick={() => onPick(g)}
            onKeyDown={(e) => onKey(e, g)}
          >
            {paths.map((d) => (
              <path key={d} d={d} fill={fillOf(state)} className={styles.muscle} />
            ))}
            {state === 'covered'
              ? paths.map((d) => {
                  const c = pathCentre(d);
                  return <path key={`t${d}`} d={`M${c.x - 3.2},${c.y} l2.2,2.4 l4.4,-5`} className={styles.tick} aria-hidden="true" />;
                })
              : null}
          </g>
        );
      })}
      {/* Decorative shading over the muscles (shapes unchanged): the group colour still shows through. Layer strengths: --cf-volume, --cf-edge, --cf-fibre, --cf-rim. */}
      <g aria-hidden="true" className={styles.shade} pointerEvents="none" clipPath={`url(#c${uid})`}>
        <g className={styles.volume}>
          {all.map((d) => (
            <path key={d} d={d} fill={`url(#v${uid})`} />
          ))}
        </g>
        <g className={styles.fibre}>
          {all.map((d) => (
            <path key={d} d={d} fill={`url(#f${uid})`} />
          ))}
        </g>
        <g className={styles.edge} filter={`url(#b${uid})`}>
          {all.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
        <g className={styles.rim} transform="translate(-0.6,-0.6)">
          {all.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
      </g>
      <g aria-hidden="true">
        {sil.accents.map((d) => (
          <path key={d} d={d} className={styles.accent} />
        ))}
      </g>
    </svg>
  );
}
