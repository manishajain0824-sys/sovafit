import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COACH_CHAT_HREF, COACH_PROFILE_HREF, coachProfileHint, openChatFrom } from './coach-nav';

describe('coach navigation (build 13: chat first)', () => {
  it('the chat is the root of the coach stack, so Back from the Coach screen lands on it', () => {
    const layout = readFileSync(join(__dirname, '../app/(app)/coach/_layout.tsx'), 'utf8');
    expect(layout).toMatch(/initialRouteName:\s*'chat'/);
    expect(COACH_CHAT_HREF).toBe('/coach/chat');
    expect(COACH_PROFILE_HREF).toBe('/coach');
  });

  it('does nothing when the chat is already open', () => expect(openChatFrom('/coach/chat')).toBeNull());

  it('goes back down to the existing chat from the Coach screen and Meals from <coach> (no second chat)', () => {
    expect(openChatFrom('/coach')).toBe('dismissTo');
    expect(openChatFrom('/coach-meals')).toBe('dismissTo');
    expect(openChatFrom('/coach-meals/0b0f6a1e-2c55-4f7e-9d4e-3a1b2c3d4e5f')).toBe('dismissTo');
  });

  it('opens the chat from anywhere else', () => {
    expect(openChatFrom('/today')).toBe('navigate');
    expect(openChatFrom('/workouts')).toBe('navigate');
    expect(openChatFrom('/coaching')).toBe('navigate');
  });

  it("the header hint names the coach's first name", () => {
    expect(coachProfileHint('Maya')).toBe('Opens Maya’s profile');
    expect(coachProfileHint(null)).toBe('Opens your coach’s profile');
  });
});
