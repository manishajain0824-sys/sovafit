// The New Year greeting's four-second tune: "Auld Lang Syne" (public-domain melody), our own synthesis, not a
// recording. Same rules as the app's other sounds: silent switch on = silent; mixes with the client's music. Never throws.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import tune from '../../assets/sounds/new-year-tune.wav';

const warn = (e: unknown) => console.warn(`[new-year-sound] ${e instanceof Error ? e.message : String(e)}`);

/** Plays the tune once; the returned function stops it (a tap to skip, or the greeting ending). */
export function playNewYearTune(): () => void {
  let stopped = false;
  let player: AudioPlayer | null = null;
  void (async () => {
    await setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false });
    if (stopped) return;
    player = createAudioPlayer(tune);
    player.play();
  })().catch(warn);
  return () => {
    stopped = true;
    if (!player) return;
    try {
      player.pause();
      player.remove();
    } catch (e) {
      warn(e);
    }
    player = null;
  };
}
