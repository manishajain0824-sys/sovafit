// The three screens show grey shapes while they first load, never a spinner (MJ 24 Dec, pic-4).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe.each([
  ['Community', 'app/(app)/(tabs)/community.tsx', 'CommunityFeedShapes'],
  ['Chats', 'app/(app)/messages/index.tsx', 'ChatListShapes'],
  ['coach chat', 'app/(app)/coach/chat.tsx', 'ChatThreadShapes'],
])('%s', (_n, file, shapes) => {
  it('uses grey shapes and has no spinner', () => {
    const s = src(file);
    expect(s).toContain(`<${shapes}`);
    expect(s).not.toContain('ActivityIndicator');
  });
});

it('Food grey rows use the shared fading Skeleton', () => {
  expect(src('components/food/food-ui.tsx')).toContain("from '@/components/ui/skeleton'");
});

it('the calorie card waits for the day and for the targets (kcalCardWait), fed by what the targets read really said', () => {
  const food = src('app/(app)/(tabs)/(food)/food.tsx');
  expect(food).toContain('kcalCardWait({ dayStatus: status, mealCount: meals.length, hasTargets: dayTarget.targets !== null, targets: food.targetsRead })');
  expect(food).toContain('loading={cardWait.loading} noTargetsLine={cardWait.noTargetsLine}');
  const state = src('lib/use-food.tsx');
  expect(state).toContain("setTargetsRead('read');");
  expect(state).toContain("setTargetsRead((s) => (s === 'read' ? s : 'failed'))");
});

it('Food keeps room for "More nutrients" while the calorie card shows shapes, on a day the strip says has meals', () => {
  const food = src('app/(app)/(tabs)/(food)/food.tsx');
  expect(food).toContain('nutrientsRoom(cardWait.loading, food.mealDays.has(day))');
  expect(food).toContain('<MoreNutrientsShape');
});
