import { describe, expect, it } from 'vitest';
import { CLIENT_TEXT } from '@caltracker/shared';
import { MAX_NUDGE_CARDS, nudgeAction, rememberDismissed, visibleNudges, type NudgeRow } from './nudges-logic';

const W = '11111111-1111-4111-8111-111111111111';
const row = (over: Partial<NudgeRow> = {}): NudgeRow => ({
  id: 'a',
  key: 'quiet_week',
  title: CLIENT_TEXT.quiet_week.title,
  body: CLIENT_TEXT.quiet_week.body,
  workoutId: null,
  createdAt: '2026-12-14T09:00:00Z',
  ...over,
});

describe('visibleNudges', () => {
  it('shows the newest first and at most two', () => {
    const rows = [
      row({ id: '1', createdAt: '2026-12-12T09:00:00Z' }),
      row({ id: '2', createdAt: '2026-12-14T09:00:00Z' }),
      row({ id: '3', createdAt: '2026-12-13T09:00:00Z' }),
    ];
    expect(visibleNudges(rows, new Set()).map((r) => r.id)).toEqual(['2', '3']);
    expect(MAX_NUDGE_CARDS).toBe(2);
  });
  it('hides dismissed ones and keys this build does not know', () => {
    const rows = [row({ id: '1' }), row({ id: '2', key: 'brand_new' }), row({ id: '3', key: 'rescan' })];
    expect(visibleNudges(rows, new Set(['1'])).map((r) => r.id)).toEqual(['3']);
  });
  it('drops wording that breaks the client rules, even from the server', () => {
    expect(visibleNudges([row({ body: 'You failed to train this week.' })], new Set())).toEqual([]);
    expect(visibleNudges([row({ body: 'Your weight is up.' })], new Set())).toEqual([]);
  });
  it('accepts every built-in client nudge text', () => {
    for (const k of ['quiet_week', 'rescan'] as const) {
      expect(visibleNudges([row({ key: k, title: CLIENT_TEXT[k].title, body: CLIENT_TEXT[k].body })], new Set())).toHaveLength(1);
    }
    const waiting = CLIENT_TEXT.session_waiting.body.replace('{workout}', 'Upper A');
    expect(visibleNudges([row({ key: 'missed_session', title: CLIENT_TEXT.session_waiting.title, body: waiting })], new Set())).toHaveLength(1);
  });
});

describe('rememberDismissed', () => {
  it('adds the id and forgets ids the server no longer lists', () => {
    expect(rememberDismissed(new Set(['old', 'x']), 'new', ['x'])).toEqual(['x', 'new']);
  });
});

describe('nudgeAction', () => {
  it('missed session opens its workout, quiet week opens the chat, a scan reminder has none', () => {
    expect(nudgeAction({ key: 'missed_session', workoutId: W })).toEqual({ label: 'Open workout', href: `/plan/${W}` });
    expect(nudgeAction({ key: 'missed_session', workoutId: null })).toBeNull();
    expect(nudgeAction({ key: 'quiet_week', workoutId: null })?.href).toBe('/coach/chat');
    expect(nudgeAction({ key: 'rescan', workoutId: null })).toBeNull();
  });
});
