// The logger's 3-wheel time picker (Luis #54 set time field, #72 set timer): wheel 1 = presets, wheel 2 = minutes,
// wheel 3 = seconds (same idea as the coach builder's m:ss wheel, #34). Pure helpers, so the numbers are tested.

/** The minutes wheel runs 0 to 99, or further when a stored time is longer (it is shown as it is, never cut). */
export const WHEEL_MAX_MINUTES = 99;
/** The preset wheel: a few common times, in seconds. */
export const TIME_PRESETS: readonly number[] = [15, 30, 45, 60, 90, 120, 180, 300, 600];
/** The three quick-preset pills. */
export const QUICK_PRESETS: readonly number[] = TIME_PRESETS.slice(0, 3);

/** A time as the wheels' minutes and seconds. Blank is 0:00. */
export function splitWheel(seconds: number | null): { minutes: number; seconds: number } {
  const total = Math.max(0, Math.round(seconds ?? 0));
  const minutes = Math.floor(total / 60);
  return { minutes, seconds: total % 60 };
}

export const joinWheel = (minutes: number, seconds: number): number => minutes * 60 + seconds;

/** "30 s", "45 s", "1 min", "1:30", "5 min". */
export function presetLabel(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s === 0 ? `${m} min` : `${m}:${String(s).padStart(2, '0')}`;
}

/** The row a wheel rests on at `offset` px (rows `rowHeight` tall, `count` of them). */
export function wheelIndexAt(offset: number, rowHeight: number, count: number): number {
  return Math.min(count - 1, Math.max(0, Math.round(offset / rowHeight)));
}

/** The preset wheel's row for a time, or -1 when it is none of them. */
export const presetIndex = (seconds: number): number => TIME_PRESETS.indexOf(seconds);
