// Logger v2 tool row: the words and the small state rules for the stopwatch and timer tools, pure so they are tested.
// The labels never carry the live time (VoiceOver would announce it every second); the full-screen view has the time.
import { TIME_PRESETS } from '@/lib/time-wheel';
export const stopwatchToolLabel = (running: boolean, ms: number): string => `Stopwatch, ${running ? 'running' : ms > 0 ? 'paused' : 'stopped'}`;
export const timerToolLabel = (running: boolean, done: boolean): string => (done ? "Timer, time's up" : running ? 'Timer, running' : 'Set timer');
/** The text beside the timer's hourglass: the live countdown while it runs (not in the accessibility label, which would be announced every second), nothing when idle. */
export const timerPillText = (running: boolean, clock: string): string | null => (running ? clock : null);
/** The times offered on the full-screen timer (seconds): common rests, so a new one is one tap, also at "Time's up". */
export const BIG_TIMER_PRESETS: readonly number[] = TIME_PRESETS.filter((s) => s >= 30 && s <= 180);
/** Which preset is the timer's current length (none when a custom time was picked). */
export const selectedBigPreset = (total: number): number | null => (BIG_TIMER_PRESETS.includes(total) ? total : null);
/** The full-screen timer can only stay open while the timer runs: once it stops (Stop, Done), the next start must not jump into it. */
export const bigStaysOpen = (big: boolean, running: boolean): boolean => big && running;
