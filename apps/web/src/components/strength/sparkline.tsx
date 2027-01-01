import { useId } from 'react';

/**
 * A small trend line (decoration: the numbers beside it say the same): a brand line on a soft fill, with a dot on the
 * latest value. `invert` draws a falling series as rising (assisted lifts, where less help is progress). `stretch`
 * fills whatever width the box has (the InBody tiles; no dot, which would be squashed).
 */
export function Sparkline({ values, invert = false, stretch = false, className }: { values: readonly number[]; invert?: boolean; stretch?: boolean; className?: string | undefined }) {
  const fill = `${useId().replace(/:/g, '')}-fill`;
  const W = 64;
  const H = 24;
  const PAD = 3;
  if (values.length < 2) return <span className={className} aria-hidden="true" />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const x = (i: number) => PAD + (i / (values.length - 1)) * (W - 2 * PAD);
  const y = (v: number) => {
    const t = max === min ? 0.5 : (v - min) / (max - min);
    return PAD + (invert ? t : 1 - t) * (H - 2 * PAD);
  };
  const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return (
    <svg
      className={className}
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio={stretch ? 'none' : undefined}
      overflow="visible"
      aria-hidden="true"
      focusable="false"
      data-testid="sparkline"
    >
      <defs>
        <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--ct-brand)" stopOpacity={0.24} />
          <stop offset="1" stopColor="var(--ct-brand)" stopOpacity={0} />
        </linearGradient>
      </defs>
      <polygon points={`${PAD},${H} ${points} ${W - PAD},${H}`} fill={`url(#${fill})`} />
      <polyline points={points} fill="none" stroke="var(--ct-brand)" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      {stretch ? null : <circle cx={x(values.length - 1)} cy={y(values.at(-1)!)} r={3} fill="var(--ct-brand)" stroke="var(--ct-card)" strokeWidth={1.5} />}
    </svg>
  );
}
