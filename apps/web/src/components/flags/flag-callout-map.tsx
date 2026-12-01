'use client';

import type { CSSProperties } from 'react';
import { FIGURE_HEIGHT, FIGURE_WIDTH, calloutLayout, separatePins, type BodyView, type MapPin } from '@caltracker/shared';
import { BodyMap, type BodyMapProps } from '@/components/body-map/body-map';
import styles from './flags.module.css';

/** The one source for the sizes (CSS reads them as variables): the small figure, the leaders' room, a label's line. */
const FIGURE_PX = 110;
const LEAD_PX = 14;
const LABEL_H_PX = 18;
const LABEL_GAP_PX = 5;
/** The pin's amber ring on a small map, on screen (body-map.tsx: 15 drawing units × k, k = 200 / 110). */
const RING_PX = 15;
const SCALE = FIGURE_PX / FIGURE_WIDTH;
const u = (px: number) => px / SCALE;

/**
 * A small body map with always-visible labels (Luis, Nov 2026): each flag's name ("Right shoulder · Pain") once,
 * beside the figure on its side, joined to its numbered pin by a thin leader that goes out level first (shared
 * calloutLayout: stacked, uncrossed, clear of other pins). Pins that would overlap are nudged apart. A long name
 * stays on one line and ends in "…", with the whole name as its tooltip; screen readers get every name from the map's
 * button. The labels show only when the flags card is wide enough (flags.module.css); narrower, it is the plain
 * numbered map and the list under it.
 */
export function FlagCalloutMap({
  view,
  pins,
  skip,
  ...map
}: { view: BodyView; pins: readonly MapPin[]; skip?: ReadonlySet<string> } & Omit<BodyMapProps, 'view' | 'pins' | 'size'>) {
  const spread = separatePins(pins, u(RING_PX) * 2);
  const { callouts, height } = calloutLayout(spread, {
    labelHeight: u(LABEL_H_PX),
    gap: u(LABEL_GAP_PX),
    height: FIGURE_HEIGHT,
    ring: u(RING_PX),
    lead: u(LEAD_PX),
    ...(skip ? { skip } : {}),
  });
  const leadU = u(LEAD_PX);
  const vars = {
    '--callout-fig': `${FIGURE_PX}px`,
    '--callout-lead': `${LEAD_PX}px`,
    '--callout-label-h': `${LABEL_H_PX}px`,
    '--callout-h': `${Math.ceil(height * SCALE)}px`,
  } as CSSProperties;
  return (
    <div className={styles.calloutMap} data-callouts={callouts.length > 0 ? '' : undefined} style={vars}>
      <div className={styles.calloutFigure}>
        <BodyMap view={view} size="small" pins={spread} {...map} />
      </div>
      {callouts.length > 0 ? (
        <svg className={styles.leaders} viewBox={`${-leadU} 0 ${FIGURE_WIDTH + 2 * leadU} ${height}`} preserveAspectRatio="xMidYMin meet" aria-hidden="true">
          {callouts.map((c) => (
            <polyline key={c.key} points={c.route.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} className={styles.leader} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
      ) : null}
      {callouts.map((c) => (
        <span
          key={c.key}
          className={styles.callout}
          data-side={c.side}
          data-testid="flag-callout"
          title={c.pin.title}
          aria-hidden="true"
          style={{ top: Math.round(c.y * SCALE - LABEL_H_PX / 2) }}
        >
          <b className={styles.calloutNumber}>{c.pin.label}</b>
          {/* The whole name where there is room, else without the side ("Shoulder · Pain"); either ends in "…". */}
          <span className={`${styles.calloutName} ${styles.calloutFull}`}>{c.pin.name}</span>
          <span className={`${styles.calloutName} ${styles.calloutShort}`}>{c.pin.short ?? c.pin.name}</span>
        </span>
      ))}
    </div>
  );
}
