import { describe, expect, it } from 'vitest';
import { CardRequest, cardText, type AwardResult, type CommunityCard } from '@caltracker/shared';
import type { AlbumItem } from './album-logic';
import {
  cardLinesShown,
  postErrorMessage,
  prShareCard,
  shareHref,
  shareStillWaiting,
  shareTapStep,
  stickerShareCard,
  waitingShareStep,
  workoutShareCard,
} from './community-share';
import { sampleLog } from './log-fixtures';

const completedLog = () => sampleLog({ status: 'completed', finishedAt: '2026-11-05T10:00:00.000Z' });

const item = (owned: boolean): AlbumItem => ({
  key: 'cat',
  name: 'Cat',
  fact: '',
  kind: 'ladder',
  owned,
  count: owned ? 1 : 0,
  shiny: true,
  badge: null,
  firstEarnedAt: null,
  requirement: null,
  tag: null,
});

const award = (prs: AwardResult['prs']): AwardResult => ({ ladder: null, drop: null, rare: [], landmarks: [], milestone: null, prs });

describe('community share requests', () => {
  it('asks for an owned sticker by key only (shiny comes from the database)', () => {
    expect(stickerShareCard(item(false))).toBeNull();
    expect(stickerShareCard(item(true))).toEqual({ kind: 'sticker', stickerKey: 'cat' });
  });

  it('asks for a finished workout by id only, once its award is on the server', () => {
    const log = completedLog();
    const card = workoutShareCard(log, award([]));
    expect(card).toEqual({ kind: 'workout', logId: log.id });
    expect(CardRequest.safeParse(card).success).toBe(true);
    expect(workoutShareCard(log, null)).toBeNull();
    expect(workoutShareCard({ ...log, status: 'in_progress' }, award([]))).toBeNull();
  });

  it('offers PRs only when the award has some', () => {
    const log = completedLog();
    const pr = { exerciseId: 'x', kind: 'heaviest' as const, valueKg: 100, reps: null, logId: log.id, achievedAt: '2026-11-06T10:00:00Z' };
    expect(prShareCard(log, award([pr]))).toEqual({ kind: 'pr', logId: log.id });
    expect(prShareCard(log, award([]))).toBeNull();
    expect(prShareCard(log, null)).toBeNull();
  });

  it('passes the request to the composer as JSON', () => {
    const href = shareHref({ kind: 'sticker', stickerKey: 'cat' });
    expect(href.pathname).toBe('/community/new');
    expect(JSON.parse(href.params.card)).toEqual({ kind: 'sticker', stickerKey: 'cat' });
  });

  it('turns refusals into friendly messages', () => {
    expect(postErrorMessage('42501', true)).toBe('You can only share your own stickers and finished workouts.');
    expect(postErrorMessage('22023', true)).toMatch(/synced/);
    expect(postErrorMessage('42501', false)).toBe('You can’t post in the community right now.');
    expect(postErrorMessage('XX000', false)).toBe('Couldn’t post. Please try again.');
  });
});

describe('the shared workout card (owner, 2026-11-21)', () => {
  const card: CommunityCard = {
    kind: 'workout',
    logId: '00000000-0000-4000-8000-000000000001',
    workoutName: 'Lower',
    finishedAt: null,
    exerciseCount: 7,
    setCount: 23,
    stickerKey: 'hippo',
    multiple: 2.6,
    shiny: false,
    volumeKg: 3963.5,
  };
  it('shows only the sticker and the headline: no workout name, no "N exercises · N sets"', () => {
    const t = cardText(card, 'lb', 'Pat Example');
    expect(t.title).toMatch(/^Pat lifted/);
    expect(cardLinesShown(card, t)).toEqual([]);
  });
  it('an older card without the weight keeps its lines (its name is the headline)', () => {
    const old = { ...card, volumeKg: null };
    const t = cardText(old, 'lb', 'Pat Example');
    expect(cardLinesShown(old, t)).toEqual(t.lines);
    expect(t.lines.length).toBeGreaterThan(0);
  });
});

describe('a tap on the summary\'s Share (owner, 26 Dec 2026)', () => {
  it('opens once the award is there', () => {
    expect(shareTapStep(true, true)).toBe('open');
    expect(shareTapStep(true, false)).toBe('open');
  });

  it('waits, and opens by itself, while the award of a workout just finished here is on its way', () => {
    expect(shareTapStep(false, true)).toBe('wait');
  });

  it('says it is not ready when no award is coming (an older workout without one)', () => {
    expect(shareTapStep(false, false)).toBe('not_ready');
  });
});

describe('a Share tap that waits for the award (review, 26 Dec 2026)', () => {
  const waiting = { waiting: true, hasCard: false, hasPrCard: false, awardGone: false };

  it('does nothing while the award is still on its way, or when nobody tapped Share', () => {
    expect(waitingShareStep(waiting)).toBe('none');
    expect(waitingShareStep({ waiting: false, hasCard: true, hasPrCard: true, awardGone: false })).toBe('none');
    expect(waitingShareStep({ waiting: false, hasCard: false, hasPrCard: false, awardGone: true })).toBe('none');
  });

  it('opens the workout card once the award is there, or the choice when it set PRs', () => {
    expect(waitingShareStep({ ...waiting, hasCard: true })).toBe('card');
    expect(waitingShareStep({ ...waiting, hasCard: true, hasPrCard: true })).toBe('menu');
  });

  it('says not ready when no award will come', () => {
    expect(waitingShareStep({ ...waiting, awardGone: true })).toBe('refuse');
  });

  it('only the tap starts the wait; opening or refusing ends it', () => {
    expect(shareStillWaiting('wait')).toBe(true);
    expect(shareStillWaiting('opened')).toBe(false);
    expect(shareStillWaiting('refused')).toBe(false);
  });

  it('is given up when another screen opens over the summary: the award arriving later opens nothing', () => {
    // Share tapped, then a message push tapped (blur); the award arrives while the chat is on top.
    const afterBlur = shareStillWaiting('blur');
    expect(afterBlur).toBe(false);
    expect(waitingShareStep({ waiting: afterBlur, hasCard: true, hasPrCard: false, awardGone: false })).toBe('none');
  });

  it('is given up on "Add missed sets": the reopened workout is never covered by the composer', () => {
    const afterReopen = shareStillWaiting('reopen');
    expect(waitingShareStep({ waiting: afterReopen, hasCard: true, hasPrCard: true, awardGone: false })).toBe('none');
  });
});
