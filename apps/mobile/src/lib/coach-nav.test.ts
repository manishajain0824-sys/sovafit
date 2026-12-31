import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chatInStack, COACH_CHAT_HREF, COACH_INFO_HREF, COACH_MEDIA_HREF, COACH_PROFILE_HREF, COACH_SEARCH_HREF, chatInfoHint, coachProfileHint, openChatFrom, type NavState } from './coach-nav';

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

  it('pushes a chat on Recipes opened from the Food tab, where no chat sits underneath', () => {
    expect(openChatFrom('/coach-meals', false)).toBe('push');
    expect(openChatFrom('/coach-meals/0b0f6a1e-2c55-4f7e-9d4e-3a1b2c3d4e5f', false)).toBe('push');
  });

  it('treats the one recipe list, which the Coach screen opens, the same way (no second chat)', () => {
    for (const path of ['/recipes', '/recipes/0b0f6a1e-2c55-4f7e-9d4e-3a1b2c3d4e5f', '/recipes/edit']) {
      expect(openChatFrom(path)).toBe('dismissTo');
      expect(openChatFrom(path, false)).toBe('push');
    }
    expect(openChatFrom('/recipes-archive')).toBe('navigate');
  });

  it('finds the chat in the open stacks', () => {
    const tabs = { name: '(tabs)' };
    const meals = { name: 'coach-meals' };
    const app = (routes: Array<{ name: string; state?: NavState }>): NavState => ({ routes: [{ name: '(app)', state: { routes } }] });
    expect(chatInStack(undefined)).toBe(false);
    expect(chatInStack(app([tabs, meals]))).toBe(false);
    expect(chatInStack(app([tabs, { name: 'coach', state: { routes: [{ name: 'chat' }, { name: 'index' }] } }, meals]))).toBe(true);
    expect(chatInStack(app([tabs, { name: 'coach', state: { routes: [{ name: 'index' }] } }]))).toBe(false);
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

  it('Chat info, Search and Media sit above the chat, so Show in chat goes back down to it', () => {
    expect([COACH_INFO_HREF, COACH_SEARCH_HREF, COACH_MEDIA_HREF]).toEqual(['/coach/info', '/coach/search', '/coach/media']);
    for (const path of [COACH_INFO_HREF, COACH_SEARCH_HREF, COACH_MEDIA_HREF]) expect(openChatFrom(path)).toBe('dismissTo');
  });

  it("the header hint says the coach's name opens Chat info", () => {
    expect(chatInfoHint('Maya')).toBe('Opens chat info: search, photos and Maya’s profile');
    expect(chatInfoHint(null)).toBe('Opens chat info: search, photos and your coach’s profile');
  });
});
