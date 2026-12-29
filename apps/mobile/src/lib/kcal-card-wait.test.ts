import { describe, expect, it } from 'vitest';
import { kcalCardWait, nutrientsRoom } from './kcal-card-wait';

// The calorie card never says something it doesn't know yet (MJ 24 Dec, pic-2; review of 2d41352f): no numbers before
// the day is read, and no "Your coach hasn't set targets yet" before the targets are read.
const wait = (o: Partial<Parameters<typeof kcalCardWait>[0]>) => kcalCardWait({ dayStatus: 'ready', mealCount: 0, hasTargets: false, targets: 'unknown', ...o });

describe('kcalCardWait', () => {
  it('cold start, nothing saved: grey shapes, and no line about targets', () => {
    expect(wait({ dayStatus: 'loading' })).toEqual({ loading: true, noTargetsLine: false });
  });

  it('the day arrived empty but the targets are still being read: the shapes stay, still no line', () => {
    expect(wait({ dayStatus: 'ready' })).toEqual({ loading: true, noTargetsLine: false });
  });

  it('the targets were read and there are none: the numbers, with the line', () => {
    expect(wait({ targets: 'read' })).toEqual({ loading: false, noTargetsLine: true });
  });

  it('the targets were read and there are some: the numbers, no line', () => {
    expect(wait({ targets: 'read', hasTargets: true })).toEqual({ loading: false, noTargetsLine: false });
    // Saved targets are known before any read ends.
    expect(wait({ targets: 'unknown', hasTargets: true })).toEqual({ loading: false, noTargetsLine: false });
  });

  it('saved food shows at once, with no grey flash and no line until the targets are read', () => {
    expect(wait({ dayStatus: 'loading', mealCount: 2 })).toEqual({ loading: false, noTargetsLine: false });
    expect(wait({ dayStatus: 'loading', mealCount: 2, targets: 'read' })).toEqual({ loading: false, noTargetsLine: true });
  });

  it('the targets read failed with no saved copy: never the line, never shapes that stay', () => {
    expect(wait({ targets: 'failed' })).toEqual({ loading: false, noTargetsLine: false });
    expect(wait({ dayStatus: 'failed', targets: 'failed' })).toEqual({ loading: false, noTargetsLine: false });
  });

  it('offline or failed day: what the card does today (numbers), even while the targets read is still out', () => {
    expect(wait({ dayStatus: 'offline' })).toEqual({ loading: false, noTargetsLine: false });
    expect(wait({ dayStatus: 'failed' })).toEqual({ loading: false, noTargetsLine: false });
  });
});

// The add buttons sit under "More nutrients". With no room kept for that line they drop when the numbers arrive
// (Fable look, 25 Dec, load-01/02).
describe('nutrientsRoom', () => {
  it('keeps room for the line while the card shows shapes and the week strip says that day has meals', () => {
    expect(nutrientsRoom(true, true)).toBe(true);
  });
  it('keeps none for a day with no meals: an empty day has no such line, so the buttons would jump up instead', () => {
    expect(nutrientsRoom(true, false)).toBe(false);
  });
  it('never beside real numbers', () => {
    expect(nutrientsRoom(false, true)).toBe(false);
  });
});
