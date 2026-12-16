import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Painter P4 (owner, 15 Dec 2026): Today has no separate "Swapped" card in any state. The components render natively, so
// this guards the source: the card, its chip, its line and its test ids stay gone; the pre-start tag stays.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const cards = read('./today-cards.tsx');
const screen = read('../../app/(app)/(tabs)/today.tsx');

describe('Today: no separate Swapped card', () => {
  it('has no SwappedCard, no "Still in your plan" line and no swapped-card test ids', () => {
    for (const src of [cards, screen]) {
      expect(src).not.toContain('SwappedCard');
      expect(src).not.toContain('Still in your plan');
      expect(src).not.toContain('today-swapped-${');
      expect(src).not.toContain('today-swap-view-');
      expect(src).not.toContain('today-swap-continue-');
      expect(src).not.toContain('swappedLine');
    }
  });

  it('shows a swapped-in workout as the ordinary done or going card, without a swapped line', () => {
    expect(screen).toContain('<SwapLogCard');
    const card = cards.slice(cards.indexOf('export function SwapLogCard'), cards.indexOf('export function ExtraCard') - 300);
    expect(card).toContain('<DoneRow');
    expect(card).not.toMatch(/Swapped/);
  });

  it('keeps the pre-start "Swapped from X / Undo" tag and its test ids', () => {
    expect(cards).toContain('today-swapped-from-${workout.id}');
    expect(cards).toContain('today-swap-undo-${workout.id}');
    expect(cards).toContain('`Swapped from ${swappedFrom.name}`');
  });
});
