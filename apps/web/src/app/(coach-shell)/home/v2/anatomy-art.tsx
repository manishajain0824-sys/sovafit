import { FIGURE_HEAD, FIGURE_MUSCLES, FIGURE_SILHOUETTE, FIGURE_WIDTH } from '@caltracker/shared';

const MIRROR = `translate(${FIGURE_WIDTH},0) scale(-1,1)`;

/**
 * The faint muscle drawing on the redesigned Home's "Run an assessment" card: the front of our own body-map figure
 * (packages/shared anatomy/figure.ts, the same drawing as the assessment and flag maps), head to hips, in thin lines.
 * No picture file and no new artwork; it takes the card's text colour (the card sets its opacity).
 */
export function AnatomyArt() {
  const muscles = Object.entries(FIGURE_MUSCLES.front).flatMap(([id, d]) => (d ? [[id, d] as const] : []));
  return (
    <svg viewBox="28 4 144 250" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" aria-hidden="true" focusable="false" data-testid="anatomy-art">
      <ellipse cx={FIGURE_HEAD.cx} cy={FIGURE_HEAD.cy} rx={FIGURE_HEAD.rx} ry={FIGURE_HEAD.ry} />
      <path d={FIGURE_SILHOUETTE} strokeWidth="1.5" />
      <path d={FIGURE_SILHOUETTE} strokeWidth="1.5" transform={MIRROR} />
      {muscles.map(([id, d]) => (
        <g key={id}>
          <path d={d} />
          <path d={d} transform={MIRROR} />
        </g>
      ))}
    </svg>
  );
}
