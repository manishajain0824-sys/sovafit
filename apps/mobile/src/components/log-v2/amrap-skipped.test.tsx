import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives and the kit parts are plain tags.
const big = { on: false };
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Text: 'Text', View: 'View' }));
vi.mock('@/components/ui', () => ({ Card: 'Card' }));
vi.mock('@/components/ui/divider', () => ({ Divider: 'Divider' }));
vi.mock('@/components/log/exercise-thumb', () => ({ ExerciseThumb: 'Thumb' }));
vi.mock('@/lib/use-large-text', () => ({ useLargeText: () => big.on }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'sans' }));
vi.mock('@/theme/theme', () => ({ palette: {} }));
vi.mock('@/theme/typography', () => ({ logMaxFontScale: () => 1 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ logText: () => ({}), space: { 1: 4, 2: 8, 3: 12, 3.5: 14, 4: 16, 4.5: 18 } }) }));

const { AmrapSkipped } = await import('./amrap-skipped');

type El = { type: unknown; props: Record<string, unknown> };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    if (typeof el.type === 'function') return walk((el.type as (p: unknown) => unknown)(el.props), out);
    out.push(el);
    walk(el.props.children, out);
  }
  return out;
};
const words = (els: El[]) => els.filter((e) => e.type === 'Text').map((e) => [e.props.children].flat().join(''));

const rows = [
  { id: 'a', name: 'Pullups', reps: 5, detail: undefined },
  { id: 'b', name: 'Pushups', reps: 1, detail: undefined },
];
const draw = () => walk(AmrapSkipped({ label: 'AMRAP · 20 min', rows }));

describe('a skipped AMRAP, read only (drawing 29 Dec, A)', () => {
  it('says the drawn words and nothing else', () => {
    expect(words(draw())).toEqual(['AMRAP · 20 min', 'Skipped', 'No score. Nothing here can be changed.', 'One round', 'Pullups', '5 reps', 'Pushups', '1 rep']);
  });

  it('a hero card, then one with the accent line; nothing can be tapped', () => {
    const els = draw();
    expect(els.filter((e) => e.type === 'Card').map((e) => [e.props.variant, e.props.accent ?? false])).toEqual([['hero', false], ['l1', true]]);
    expect(els.filter((e) => 'onPress' in e.props)).toEqual([]);
  });
});

const stepBody = readFileSync(new URL('./step-body.tsx', import.meta.url), 'utf8');
const pages = readFileSync(new URL('./logger-v2-pages.tsx', import.meta.url), 'utf8');

describe('the step and its footer', () => {
  it('the step draws this view in place of the superset strip, tools and sets', () => {
    expect(stepBody).toContain('amrapSkippedView(log, stop.blockIndex, skippedAmraps)');
    expect(stepBody).toContain('<AmrapSkipped');
  });
  it('never offers Skip superset; Prev/Next stay only with other steps', () => {
    expect(pages).toContain("kind={skippedView ? (prev || next ? 'superset' : 'single') : superset ? 'superset' : 'single'}");
    expect(pages).toContain('onSkip={skippedView ? null : onSkip}');
  });
});
