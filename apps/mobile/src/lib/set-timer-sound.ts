// The set timer's sound at zero (foreground only; the background alarm is the local notification's own sound).
// The guard is a pure gate, so "once, never after stop/skip, re-arms on a new start" is tested without a device.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import chime from '../../assets/sounds/timer-chime.wav';

/** Fires at most once per arm(); cancel() (stop, skip, unmount) disarms it; the next start arms it again. */
export function createZeroGate(): { arm: () => void; cancel: () => void; fire: () => boolean } {
  let armed = false;
  return {
    arm: () => {
      armed = true;
    },
    cancel: () => {
      armed = false;
    },
    fire: () => {
      const was = armed;
      armed = false;
      return was;
    },
  };
}

let player: AudioPlayer | null = null;

/** Plays the soft chime once. Silent switch on = silent; mixes with the user's music instead of stopping it. Never throws. */
export async function playTimerEndSound(): Promise<void> {
  try {
    await setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false });
    player ??= createAudioPlayer(chime);
    await player.seekTo(0);
    player.play();
  } catch (e) {
    console.warn(`[set-timer-sound] play: ${e instanceof Error ? e.message : String(e)}`);
  }
}
