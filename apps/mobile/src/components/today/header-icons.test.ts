import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { headerIconIds } from './header-icon-ids';

const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8');

describe('shared header icons (Today, Food, You)', () => {
  it('keeps the Today testIDs the flows use and suffixes them per tab', () => {
    expect(headerIconIds('today')).toEqual({
      bubble: 'today-coach-bubble',
      badge: 'today-coach-badge',
      bell: 'today-bell',
      dot: 'today-bell-dot',
      settings: 'today-settings',
      photo: 'today-profile-photo',
    });
    const all = ['today', 'food', 'you'].flatMap((p) => Object.values(headerIconIds(p)));
    expect(new Set(all).size).toBe(all.length);
  });

  it('is used by all three tabs, not duplicated', () => {
    expect(read('today-header.tsx')).toContain('<HeaderIcons idPrefix="today" />');
    expect(read('../../app/(app)/(tabs)/(food)/food.tsx')).toContain('<HeaderIcons idPrefix="food" />');
    expect(read('../../app/(app)/(tabs)/progress.tsx')).toContain('<HeaderIcons idPrefix="you" />');
    expect(read('today-header.tsx')).not.toContain('CountBadge');
  });

  it('lets the Food and You title rows wrap so the title never clips at the largest text size', () => {
    for (const f of ['(food)/food', 'progress']) {
      const src = read(`../../app/(app)/(tabs)/${f}.tsx`);
      expect(src).toMatch(/titleRow: \{[^}]*flexWrap: 'wrap'/);
      expect(src).toMatch(/title(Box|Flex): \{ flexGrow: 1, flexShrink: 0[^}]*\}/);
    }
  });
});
