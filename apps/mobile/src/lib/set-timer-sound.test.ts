import { beforeEach, describe, expect, it, vi } from 'vitest';

const { player, createAudioPlayer, setAudioModeAsync } = vi.hoisted(() => {
  const player = { play: vi.fn(), seekTo: vi.fn(() => Promise.resolve()), remove: vi.fn() };
  return {
    player,
    createAudioPlayer: vi.fn(() => player),
    setAudioModeAsync: vi.fn(() => Promise.resolve()),
  };
});
vi.mock('expo-audio', () => ({ createAudioPlayer, setAudioModeAsync }));
vi.mock('../../assets/sounds/timer-chime.wav', () => ({ default: 1 }));

import { createZeroGate, playTimerEndSound } from './set-timer-sound';

describe('createZeroGate', () => {
  it('fires once after arming', () => {
    const g = createZeroGate();
    g.arm();
    expect(g.fire()).toBe(true);
    expect(g.fire()).toBe(false);
  });
  it('does not fire when never armed or after cancel (stop/skip)', () => {
    const g = createZeroGate();
    expect(g.fire()).toBe(false);
    g.arm();
    g.cancel();
    expect(g.fire()).toBe(false);
  });
  it('re-arms on a new start', () => {
    const g = createZeroGate();
    g.arm();
    g.fire();
    g.arm();
    expect(g.fire()).toBe(true);
  });
});

describe('playTimerEndSound', () => {
  beforeEach(() => vi.clearAllMocks());
  it('respects the silent switch and mixes with other audio, then plays', async () => {
    await playTimerEndSound();
    expect(setAudioModeAsync).toHaveBeenCalledWith(
      expect.objectContaining({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false }),
    );
    expect(player.play).toHaveBeenCalledTimes(1);
  });
  it('replays from the start and never throws', async () => {
    await playTimerEndSound();
    await playTimerEndSound();
    expect(player.seekTo).toHaveBeenCalledWith(0);
    setAudioModeAsync.mockRejectedValueOnce(new Error('x'));
    await expect(playTimerEndSound()).resolves.toBeUndefined();
  });
});
