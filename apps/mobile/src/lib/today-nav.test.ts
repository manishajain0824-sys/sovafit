import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLIENT_TABS, TODAY_TOP } from './today-nav';

describe('client navigation (build 12, TH2)', () => {
  it('opens the Chats list from the chat bubble (coach chat and groups), not the Coach screen first', () => {
    expect(TODAY_TOP.coach).toBe('/messages');
    expect(TODAY_TOP.notifications).toBe('/community/notifications');
    expect(TODAY_TOP.profile).toBe('/settings');
  });

  it('has five tabs, Community in the middle and no Coach tab', () => {
    expect(CLIENT_TABS).toEqual(['today', 'workouts', 'community', 'food', 'progress']);
    const layout = readFileSync(join(__dirname, '../app/(app)/(tabs)/_layout.tsx'), 'utf8');
    const names = [...layout.matchAll(/<Tabs\.Screen\s+name="\(?([a-z]+)\)?"/g)].map((m) => m[1]);
    expect(names).toEqual([...CLIENT_TABS]);
  });
});
