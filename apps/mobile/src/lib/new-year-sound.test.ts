import { beforeEach, describe, expect, it, vi } from 'vitest';
import { playNewYearTune } from './new-year-sound';

const { player, createAudioPlayer, setAudioModeAsync } = vi.hoisted(() => {
  const player = { play: vi.fn(), pause: vi.fn(), remove: vi.fn() };
  return { player, createAudioPlayer: vi.fn(() => player), setAudioModeAsync: vi.fn(() => Promise.resolve()) };
});
vi.mock('expo-audio', () => ({ createAudioPlayer, setAudioModeAsync }));
vi.mock('../../assets/sounds/new-year-tune.wav', () => ({ default: 1 }));

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('the New Year tune', () => {
  beforeEach(() => vi.clearAllMocks());

  it('stays quiet on silent and plays over the client own music instead of stopping it', async () => {
    playNewYearTune();
    await settle();
    expect(setAudioModeAsync).toHaveBeenCalledWith({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false });
    expect(player.play).toHaveBeenCalledTimes(1);
  });

  it('stops at once when the greeting is closed, and lets the player go', async () => {
    const stop = playNewYearTune();
    await settle();
    stop();
    stop();
    expect(player.pause).toHaveBeenCalledTimes(1);
    expect(player.remove).toHaveBeenCalledTimes(1);
  });

  it('never starts when closed before it could', async () => {
    playNewYearTune()();
    await settle();
    expect(createAudioPlayer).not.toHaveBeenCalled();
    expect(player.play).not.toHaveBeenCalled();
  });

  it('is silent, not broken, when the phone cannot play it', async () => {
    setAudioModeAsync.mockRejectedValueOnce(new Error('no audio'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const stop = playNewYearTune();
    await settle();
    expect(() => stop()).not.toThrow();
    warn.mockRestore();
  });
});
