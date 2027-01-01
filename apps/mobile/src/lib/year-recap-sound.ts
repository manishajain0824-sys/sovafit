// The year recap's music: a one-minute tune that loops (assets/sounds/year-recap-tune.m4a), our own synthesis (C, Am,
// F, G at 96 bpm, then a melody, then Am, F, C, G), not a recording or a download. Same rules as the New Year tune:
// silent switch on = silent; it mixes with the client's own music. Mute and pause follow the story. Never throws: if it can't play, the story is silent.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import tune from '../../assets/sounds/year-recap-tune.m4a';

const warn = (e: unknown) => console.warn(`[year-recap-sound] ${e instanceof Error ? e.message : String(e)}`);

export type RecapMusic = { setMuted: (muted: boolean) => void; setPaused: (paused: boolean) => void; stop: () => void };

export function startRecapMusic(opts: { muted?: boolean } = {}): RecapMusic {
  let stopped = false;
  let muted = opts.muted ?? false;
  let paused = false;
  let player: AudioPlayer | null = null;
  const safely = (f: (p: AudioPlayer) => void) => {
    if (!player) return;
    try {
      f(player);
    } catch (e) {
      warn(e);
    }
  };
  void (async () => {
    await setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false });
    if (stopped) return;
    const p = createAudioPlayer(tune);
    player = p;
    p.loop = true;
    p.volume = muted ? 0 : 1;
    if (!paused) p.play();
  })().catch(warn);
  return {
    setMuted(m) {
      muted = m;
      safely((p) => {
        p.volume = m ? 0 : 1;
      });
    },
    setPaused(next) {
      if (next === paused) return;
      paused = next;
      safely((p) => (next ? p.pause() : p.play()));
    },
    stop() {
      if (stopped) return;
      stopped = true;
      safely((p) => {
        p.pause();
        p.remove();
      });
      player = null;
    },
  };
}
