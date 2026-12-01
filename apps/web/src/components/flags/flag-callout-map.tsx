'use client';

import type { CSSProperties } from 'react';
import { FIGURE_HEIGHT, FIGURE_WIDTH, calloutLayout, type BodyView, type MapPin } from '@caltracker/shared';
import { BodyMap, type BodyMapProps } from '@/components/body-map/body-map';
import styles from './flags.module.css';

/** Keep in step with flags.module.css (.calloutMap): the small figure, the label columns and the gap between. */
const FIGURE_PX = 110;
const LABEL_PX = 100;
const GAP_PX = 6;
const LABEL_H_PX = 34;
const LABEL_GAP_PX = 4;
/** The pin's amber ring on a small map, on screen (body-map.tsx: 15 drawing units × k, k = 200 / 110). */
const RING_PX = 15;
const SCALE = FIGURE_PX / FIGURE_WIDTH;
const WIDTH_PX = LABEL_PX * 2 + GAP_PX * 2 + FIGURE_PX;

/**
 * A small body map with always-visible labels (Luis, Nov 2026): each flag's name ("Right shoulder · Pain") beside the
 * figure on its pin's side, joined to the numbered pin by a thin leader line (shared calloutLayout keeps them apart
 * and uncrossed). The labels show only when the flags card is wide enough (flags.module.css); narrower, it is the
 * plain numbered map and the list under it. The labels are for the eye: the map's button already says the same words.
 */
export function FlagCalloutMap({ view, pins, ...map }: { view: BodyView; pins: readonly MapPin[] } & Omit<BodyMapProps, 'view' | 'pins' | 'size'>) {
  const { callouts, height } = calloutLayout(pins, { labelHeight: LABEL_H_PX / SCALE, gap: LABEL_GAP_PX / SCALE, height: FIGURE_HEIGHT });
  const heightPx = Math.ceil(height * SCALE);
  const figureLeft = LABEL_PX + GAP_PX;
  return (
    <div className={styles.calloutMap} data-callouts={callouts.length > 0 ? '' : undefined} style={{ '--callout-h': `${heightPx}px` } as CSSProperties}>
      <div className={styles.calloutFigure}>
        <BodyMap view={view} size="small" pins={pins} {...map} />
      </div>
      {callouts.length > 0 ? (
        <svg className={styles.leaders} viewBox={`0 0 ${WIDTH_PX} ${heightPx}`} width={WIDTH_PX} height={heightPx} aria-hidden="true">
          {callouts.map((c) => {
            const px = figureLeft + c.pin.x * SCALE;
            const py = c.pin.y * SCALE;
            const ex = c.side === 'left' ? LABEL_PX : WIDTH_PX - LABEL_PX;
            const ey = c.y * SCALE;
            const len = Math.hypot(ex - px, ey - py) || 1;
            // From the edge of the pin's ring, so the number stays clear.
            const sx = px + ((ex - px) / len) * RING_PX;
            const sy = py + ((ey - py) / len) * RING_PX;
            return <path key={c.key} d={`M${sx.toFixed(1)},${sy.toFixed(1)} L${ex},${ey.toFixed(1)}`} className={styles.leader} />;
          })}
        </svg>
      ) : null}
      {callouts.map((c) => (
        <span
          key={c.key}
          className={styles.callout}
          data-side={c.side}
          data-testid="flag-callout"
          aria-hidden="true"
          style={{ top: Math.round(c.y * SCALE - LABEL_H_PX / 2) }}
        >
          <span className={styles.calloutText}>
            <b className={styles.calloutNumber}>{c.pin.label}</b> {calloutWords(c.pin.name ?? '')}
          </span>
        </span>
      ))}
    </div>
  );
}

/** "Right shoulder · Pain" with the type kept whole, so a wrap falls before the dot ("Right shoulder" / "· Pain"). */
function calloutWords(name: string) {
  const at = name.lastIndexOf(' · ');
  if (at < 0) return name;
  return (
    <>
      {name.slice(0, at)} <span className={styles.calloutType}>{name.slice(at + 1)}</span>
    </>
  );
}
