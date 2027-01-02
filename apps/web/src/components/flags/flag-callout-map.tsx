'use client';

import type { CSSProperties } from 'react';
import { FIGURE_HEIGHT, FIGURE_WIDTH, calloutLayout, flagCalloutPins, type BodyView, type Callout, type MapPin } from '@caltracker/shared';
import { BodyMap, type BodyMapProps } from '@/components/body-map/body-map';
import styles from './flags.module.css';

/** The one source for the sizes (CSS reads them as variables): the small figure, the leaders' room, a label's line. */
export const FIGURE_PX = 110;
export const LEAD_PX = 14;
const LABEL_H_PX = 18;
const LABEL_GAP_PX = 5;
/** The compact pin's amber ring on screen (body-map.tsx, compactPins), and the least room between two pins. */
const RING_PX = 12;
const PIN_ROOM_PX = RING_PX * 2 + 3;
const SCALE = FIGURE_PX / FIGURE_WIDTH;
const u = (px: number) => px / SCALE;

/**
 * A small body map with always-visible labels (Luis, Nov 2026): each flag's name ("Right shoulder · Pain") once,
 * beside the figure on its side, joined to its numbered pin by a thin leader that goes out level first (shared
 * calloutLayout: stacked, uncrossed, clear of other pins). Pins that would overlap are nudged apart. A long name
 * reads "1 R shoulder · Pain" everywhere: on one line, only the body part may end in "…" (never the number, side or
 * type), with the whole name as its tooltip; screen readers get every name from the map's button. The labels show
 * when the flags card is wide enough (flags.module.css); narrower, the same words go in a key under the figures.
 */
export function FlagCalloutMap({
  view,
  pins,
  skip,
  outward,
  ...map
}: {
  view: BodyView;
  pins: readonly MapPin[];
  skip?: ReadonlySet<string> | undefined;
  /** Where this figure's labels go when the two figures sit side by side (all outside: front left, back right). */
  outward: 'left' | 'right';
} & Omit<BodyMapProps, 'view' | 'pins' | 'size'>) {
  // Flags on the same spot share one pin ("2,3") and one label with a line each; the rest are nudged apart, never off
  // their body part. Every leader ends at the pin showing its number.
  const { drawn: spread, labels: labelPins } = flagCalloutPins(pins, view, u(PIN_ROOM_PX), skip);
  const options = {
    labelHeight: u(LABEL_H_PX),
    gap: u(LABEL_GAP_PX),
    height: FIGURE_HEIGHT,
    ring: u(RING_PX),
    lead: u(LEAD_PX),
    // Leaders keep clear of every pin, the unlabelled ones (a Both flag's other side) too.
    obstacles: spread,
  };
  // Two layouts, and the card's width picks one (flags.module.css): labels either side of one figure a row, or all
  // outside when the front and back sit side by side.
  const beside = calloutLayout(labelPins, options);
  const outside = calloutLayout(labelPins, { ...options, only: outward });
  const vars = {
    '--callout-fig': `${FIGURE_PX}px`,
    '--callout-lead': `${LEAD_PX}px`,
    '--callout-label-h': `${LABEL_H_PX}px`,
    '--callout-h': `${Math.ceil(beside.height * SCALE)}px`,
    '--callout-h-out': `${Math.ceil(outside.height * SCALE)}px`,
  } as CSSProperties;
  return (
    <div className={styles.calloutMap} data-callouts={beside.callouts.length > 0 ? '' : undefined} data-outward={outward} style={vars}>
      <div className={styles.calloutFigure} data-callout-figure="">
        <BodyMap view={view} size="small" compactPins pins={spread} {...map} />
      </div>
      <Layer mode="beside" layout={beside} />
      <Layer mode="outside" layout={outside} />
    </div>
  );
}

function Layer({ mode, layout: { callouts, height } }: { mode: 'beside' | 'outside'; layout: { callouts: Callout[]; height: number } }) {
  if (callouts.length === 0) return null;
  const leadU = u(LEAD_PX);
  return (
    <div className={styles.calloutLayer} data-mode={mode}>
      <svg className={styles.leaders} viewBox={`${-leadU} 0 ${FIGURE_WIDTH + 2 * leadU} ${height}`} preserveAspectRatio="xMidYMin meet" aria-hidden="true">
        {callouts.map((c) => (
          <polyline key={c.key} points={c.route.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} className={styles.leader} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      {callouts.map((c) => (
        <span
          key={c.key}
          className={styles.callout}
          data-side={c.side}
          data-testid="flag-callout"
          title={c.pin.title}
          aria-hidden="true"
          style={{ top: Math.round(c.y * SCALE - (LABEL_H_PX * (c.pin.lines?.length || 1)) / 2) }}
          data-lines={c.pin.lines ? c.pin.lines.length : undefined}
        >
          {c.pin.lines ? (
            // A shared pin: a line per flag, one leader.
            c.pin.lines.map((m) => (
              <span key={m.key} className={styles.calloutLine}>
                <FlagLabelWords pin={m} />
              </span>
            ))
          ) : (
            <FlagLabelWords pin={c.pin} />
          )}
        </span>
      ))}
    </div>
  );
}

/** "1 R shoulder · Pain": the number, side and type always whole; only the body part shortens. */
export function FlagLabelWords({ pin }: { pin: MapPin }) {
  const l = pin.short;
  if (!l) return <span className={styles.calloutPart}>{pin.name}</span>;
  return (
    <>
      <b className={styles.calloutNumber}>{pin.label}</b>
      {/* The space reads "R shoulder" in the text (copy, tests); a flex row draws its gap, not the space. */}
      {l.side ? <span className={styles.calloutSide}>{l.side}</span> : null}{' '}
      <span className={styles.calloutPart}>{l.part}</span>
      <span className={styles.calloutType}>· {l.type}</span>
    </>
  );
}

/**
 * Which layout shows every label whole in a card body this wide (FlagsCard; see flags.module.css): "outside" (front and
 * back side by side, labels outside) when it fits, else "beside" (one figure a row), else the "key" under the figures.
 * `widest` is the widest label in px.
 */
export function calloutLayoutFor(bodyWidth: number, widest: number): 'key' | 'beside' | 'outside' {
  const GAP = 8;
  if (widest <= 0) return 'key';
  if (bodyWidth >= 2 * (widest + 4 + 2 * LEAD_PX + FIGURE_PX) + GAP) return 'outside';
  if (bodyWidth >= 2 * (widest + 4 + LEAD_PX) + FIGURE_PX) return 'beside';
  return 'key';
}

/**
 * A label's width on screen ("1 R shoulder · Pain"), measured in the font the labels really use (`size` in px: the
 * caption token, 12 px on a laptop and 13 px on a phone).
 */
export function measureLabel(pin: MapPin, family: string, size: number, ctx: Pick<CanvasRenderingContext2D, 'font' | 'measureText'>): number {
  const w = (text: string, weight: number) => {
    ctx.font = `${weight} ${size}px ${family}`;
    return ctx.measureText(text).width;
  };
  const l = pin.short;
  if (!l) return w(pin.name ?? '', 600);
  return w(pin.label, 800) + 4 + (l.side ? w(l.side, 700) + 4 : 0) + w(l.part, 600) + 4 + w(`· ${l.type}`, 600) + 2;
}
