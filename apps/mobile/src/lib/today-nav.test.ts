import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLIENT_TABS, TODAY_TOP } from './today-nav';

describe('client navigation (build 12, TH2)', () => {
  it('opens the Coach screen from the chat bubble, not the chat itself', () => {
    expect(TODAY_TOP.coach).toBe('/coach');
    expect(TODAY_TOP.notifications).toBe('/community/notifications');
    expect(TODAY_TOP.profile).toBe('/settings');
  });

  it('has five tabs, Community in the middle and no Coach tab', () => {
    expect(CLIENT_TABS).toEqual(['today', 'workouts', 'community', 'food', 'progress']);
    const layout = readFileSync(join(__dirname, '../app/(app)/(tabs)/_layout.tsx'), 'utf8');
    const names = [...layout.matchAll(/<Tabs\.Screen\s+name="([a-z]+)"/g)].map((m) => m[1]);
    expect(names).toEqual([...CLIENT_TABS]);
  });
});
