import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startRecapMusic } from './year-recap-sound';

const { player, createAudioPlayer, setAudioModeAsync } = vi.hoisted(() => {
  const player = { play: vi.fn(), pause: vi.fn(), remove: vi.fn(), loop: false, volume: 1 };
  return { player, createAudioPlayer: vi.fn(() => player), setAudioModeAsync: vi.fn(() => Promise.resolve()) };
});
vi.mock('expo-audio', () => ({ createAudioPlayer, setAudioModeAsync }));
vi.mock('../../assets/sounds/year-recap-loop.wav', () => ({ default: 1 }));

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('the year recap music', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    player.loop = false;
    player.volume = 1;
  });

  it('loops, stays quiet on silent and mixes with the client’s own music', async () => {
    startRecapMusic();
    await settle();
    expect(setAudioModeAsync).toHaveBeenCalledWith({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false });
    expect(player.loop).toBe(true);
    expect(player.play).toHaveBeenCalledTimes(1);
  });

  it('mute, pause and play follow the story; stop lets the player go once', async () => {
    const m = startRecapMusic();
    await settle();
    m.setMuted(true);
    expect(player.volume).toBe(0);
    m.setMuted(false);
    expect(player.volume).toBe(1);
    m.setPaused(true);
    expect(player.pause).toHaveBeenCalledTimes(1);
    m.setPaused(false);
    expect(player.play).toHaveBeenCalledTimes(2);
    m.stop();
    m.stop();
    expect(player.remove).toHaveBeenCalledTimes(1);
  });

  it('starts muted when the client muted it before', async () => {
    startRecapMusic({ muted: true });
    await settle();
    expect(player.volume).toBe(0);
  });

  it('never starts when stopped before it could', async () => {
    startRecapMusic().stop();
    await settle();
    expect(createAudioPlayer).not.toHaveBeenCalled();
  });

  it('is silent, not broken, when the phone cannot play it', async () => {
    setAudioModeAsync.mockRejectedValueOnce(new Error('no audio'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const m = startRecapMusic();
    await settle();
    expect(() => {
      m.setMuted(true);
      m.setPaused(true);
      m.stop();
    }).not.toThrow();
    warn.mockRestore();
  });
});
