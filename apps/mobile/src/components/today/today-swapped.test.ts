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

  it('has a Preview pill beside Start workout, wrapping under it, and none while the workout is going (Swap drawing v7)', () => {
    const at = cards.indexOf('testID={`today-preview-${workout.id}`}');
    expect(at).toBeGreaterThan(cards.indexOf('testID={`start-${workout.id}`}'));
    const row = cards.slice(cards.lastIndexOf('<View pointerEvents="box-none"', at), at);
    expect(row).toContain('styles.wrap');
    // Nor for a workout with nothing to preview (one the client added without exercises).
    expect(row).toContain('{going || noPreview ? null : (');
    expect(cards.slice(at, at + 200)).toContain('onPress={onCard}');
  });

  it('uses the one kit Add pill for Add meal, Add scan and Add (date of birth), and the section labels', () => {
    const tasks = read('./tasks-tile.tsx');
    const dob = read('./dob-card.tsx');
    expect(cards).toContain('<AddPill testID="today-add-meal"');
    expect(cards).not.toContain('+ Add meal');
    expect(tasks).toContain('label="Add scan"');
    expect(dob).toContain('<AddPill testID="dob-card-add"');
    expect(read('../flags/you-flags-card.tsx')).toContain('<AddPill');
    for (const label of ['Today', 'Your progress', 'Nutrition', 'Community']) expect(screen).toContain(`<SectionLabel>${label}</SectionLabel>`);
    expect(tasks).toContain('<SectionLabel>{fromLine(coach)}</SectionLabel>');
  });

  it('draws Food, Streak, Newest sticker, Community and the hero from the kit cards', () => {
    expect(cards).toContain('<Card variant="l1" testID="today-food"');
    expect(cards).toContain('<Card variant="tile"');
    expect(cards).toContain('<Card variant="row"');
    expect(cards).toContain('<Card variant="hero"');
  });
});

describe('You tab (painter P5)', () => {
  const you = read('../../app/(app)/(tabs)/progress.tsx');
  it('draws the hero, goal row, tiles and flags card from the kit and keeps every testID', () => {
    expect(you).toContain('<SectionLabel>This week</SectionLabel>');
    expect(you).toContain('<Card variant="hero" testID="progress-week-card">');
    expect(you).toContain('variant="nested"');
    expect(you).toContain('<Card variant="row" testID="progress-goal"');
    expect(you).toContain('<Card variant="tile"');
    expect(you).not.toContain('<Hero');
    for (const label of ['This week', 'Injuries and goal', 'Progress']) expect(you).toContain(`<SectionLabel>${label}</SectionLabel>`);
    // The box words live in week-stat-boxes.ts now (the boxes open pages); the page draws that list.
    const boxes = read('../../lib/week-stat-boxes.ts');
    expect(you).toContain('weekStatBoxes(week)');
    expect(boxes).toContain("'weeks streak'");
    expect(boxes).not.toContain('wk');
    expect(you).not.toContain('wk');
    expect(read('../flags/you-flags-card.tsx')).toContain('<Card variant="l1" testID="you-flags-card"');
    for (const id of ['progress-week', 'goal-text', 'goal-date', 'goal-countdown', 'progress-strength', 'progress-zoo', 'progress-food']) expect(you).toContain(id);
    expect(you).toContain('<Pill testID="goal-countdown" variant="action"');
  });
});
