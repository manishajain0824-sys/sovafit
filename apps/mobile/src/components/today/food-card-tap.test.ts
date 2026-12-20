import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { foodTodayHref } from '../../lib/food-logic';

const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8');
const cards = read('./today-cards.tsx');
const food = cards.slice(cards.indexOf('export function FoodCard'), cards.indexOf('// ---- Streak and Newest sticker'));

describe("Today's Food card opens Food for today (MJ, 19 Dec)", () => {
  it('the whole card is one button, labelled like the Streak and Community cards, with a pressed state', () => {
    expect(food).toContain('testID="today-food-open"');
    expect(food).toMatch(/accessibilityRole="button"/);
    expect(food).toContain("const label = ['Food today'");
    expect(food).toContain('accessibilityLabel={label}');
    expect(food).toContain('accessibilityHint="Opens Food for today"');
    expect(food).toMatch(/pressed && styles\.pressed/);
    expect(food).toContain('router.navigate(foodTodayHref(Date.now()))');
  });

  it('Add meal keeps its own action and is not nested inside the card button', () => {
    expect(food).toContain('<AddPill testID="today-add-meal"');
    expect(food).toContain('router.push(ADD_MEAL_HREF)');
    const open = food.indexOf('testID="today-food-open"');
    const openEnd = food.indexOf('/>', open);
    const pill = food.indexOf('<AddPill');
    // The card button is a self-closing sibling drawn under the content, so the pill can never sit inside it.
    expect(food.slice(food.lastIndexOf('<Pressable', open), openEnd)).not.toContain('<AddPill');
    expect(pill).toBeGreaterThan(openEnd);
    // The content lets taps through to the card button, except on the pill.
    expect(food).toContain('pointerEvents="box-none"');
    expect(food).toContain('pointerEvents="none"');
  });

  it('the Food tab jumps to today on every tap, whichever day was picked there before', () => {
    const a = foodTodayHref(1);
    const b = foodTodayHref(2);
    expect(a).toEqual({ pathname: '/food', params: { at: '1' } });
    expect(a.params.at).not.toBe(b.params.at);
    const tab = read('../../app/(app)/(tabs)/(food)/food.tsx');
    expect(tab).toContain('useLocalSearchParams');
    expect(tab).toMatch(/setDay\(localToday\(\)\)/);
  });
});
