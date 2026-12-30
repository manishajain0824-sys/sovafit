// The short tick when a round counts (AMRAP plan, section 5). Silent switch on = silent; mixes with the user's music.
// Never throws. The sound file is our own, made for this (assets/sounds/amrap-tick.wav), not taken from anywhere.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import tick from '../../assets/sounds/amrap-tick.wav';

let player: AudioPlayer | null = null;

export async function playAmrapTick(): Promise<void> {
  try {
    await setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false });
    player ??= createAudioPlayer(tick);
    await player.seekTo(0);
    player.play();
  } catch (e) {
    console.warn(`[amrap-sound] play: ${e instanceof Error ? e.message : String(e)}`);
  }
}
