// The year recap's own colours (approved drawing v4, "The climb"): three skies and the ink on them, light and dark.
// Light captions are the darker #2F3337 (review must-fix 8: at least 4.5:1 on every sky).
export type RecapSky = 'dawn' | 'day' | 'dusk';

export const RECAP_SKIES = {
  light: { dawn: ['#E9EEF3', '#F2CDB0'], day: ['#F3F6F8', '#BFCCD8'], dusk: ['#F7EEE6', '#E2B08C'] },
  dark: { dawn: ['#11161B', '#5C3822'], day: ['#141A20', '#3F5061'], dusk: ['#1A1411', '#7A4328'] },
} as const;

export const RECAP_INK = {
  light: { text: '#292D32', text2: '#2F3337', accent: '#80401E', dim: 'rgba(41,45,50,0.18)', chip: 'rgba(255,255,255,0.68)', object: '#3F5061', copper: '#C9773F', snow: '#FFFFFF', num: 'rgba(41,45,50,0.05)' },
  dark: { text: '#F6EEE6', text2: '#E6DDD4', accent: '#FFB27A', dim: 'rgba(246,238,230,0.22)', chip: 'rgba(255,255,255,0.1)', object: '#8FA3B6', copper: '#E27D3D', snow: '#F6EEE6', num: 'rgba(246,238,230,0.05)' },
} as const;

export type RecapInk = (typeof RECAP_INK)['light'] | (typeof RECAP_INK)['dark'];

/** The trail card: always dark slate to copper, white words (the same in Light and Dark). */
export const RECAP_CARD = { stops: ['#1A2129', '#3F5061', '#6E3C23'], kicker: '#FFC196', glow: 'rgba(255,178,122,0.45)', ridge: 'rgba(246,238,230,0.14)' } as const;

/** Fixed colours on the recap: words on a dark button or the card, the paused veil and the saved toast. */
export const RECAP_FIXED = {
  white: '#FFFFFF',
  onLightButton: '#FFFFFF',
  onDarkButton: '#141A20',
  veil: 'rgba(0,0,0,0.35)',
  pausedPill: 'rgba(20,22,24,0.85)',
  toast: '#292D32',
  toastText: '#F6EEE6',
} as const;
