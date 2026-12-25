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

it('the calorie card gets shapes until that day is read', () => {
  expect(src('app/(app)/(tabs)/(food)/food.tsx')).toMatch(/loading=\{/);
});
