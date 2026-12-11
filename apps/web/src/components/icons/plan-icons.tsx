import type { ReactNode } from 'react';

/**
 * The Coaching Plans icon set: in-house line icons (24 viewBox, 1.75 stroke, round caps, currentColor), the same style as
 * the coach sidebar's. A package or feature stores only the key; an unknown key draws the fallback, so a new icon never
 * needs a migration. Decorative: the text beside each icon names it.
 */
export const PLAN_ICONS: Record<string, ReactNode> = {
  dumbbell: <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />,
  'map-pin': (
    <>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.4" />
    </>
  ),
  smartphone: (
    <>
      <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
      <path d="M10.5 18.5h3" />
    </>
  ),
  'clipboard-check': (
    <>
      <rect x="4.5" y="4" width="15" height="17.5" rx="2.5" />
      <path d="M9 2.5h6v3H9zM8.5 13l2.4 2.4 4.6-4.9" />
    </>
  ),
  'clipboard-list': (
    <>
      <rect x="4.5" y="4" width="15" height="17.5" rx="2.5" />
      <path d="M9 2.5h6v3H9zM8.5 11h7M8.5 15h7" />
    </>
  ),
  house: <path d="M4 11 12 4l8 7M6 9.5V19a1 1 0 0 0 1 1h3.5v-5.5h3V20H17a1 1 0 0 0 1-1V9.5" />,
  layers: <path d="m12 3 9 5-9 5-9-5 9-5ZM3 12.5l9 5 9-5M3 16.5l9 5 9-5" />,
  'bar-chart': <path d="M5 20v-6M12 20V9M19 20V4M3 20.5h18" />,
  'calendar-check': (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M8 3v4M16 3v4M3.5 10h17M9 15l2.3 2.3 3.9-4" />
    </>
  ),
  apple: (
    <>
      <path d="M12 7.5c-1.6-1.3-3.6-1.7-5.2-.9C4.6 7.7 4 10.6 5 13.5c1 2.9 2.7 6 4.8 6 1 0 1.4-.6 2.2-.6s1.2.6 2.2.6c2.1 0 3.8-3.1 4.8-6 1-2.9.4-5.8-1.8-6.9-1.6-.8-3.6-.4-5.2.9Z" />
      <path d="M12 7.5c0-2 .8-3.4 2.5-4.2" />
    </>
  ),
  utensils: <path d="M7 3v8M4 3v5.5A3 3 0 0 0 7 11.5 3 3 0 0 0 10 8.5V3M7 11.5V21M17 21V3c-2.2 1.5-3 4-3 7v3h3" />,
  'cooking-pot': (
    <>
      <path d="M4 11h16v4.5A4.5 4.5 0 0 1 15.5 20h-7A4.5 4.5 0 0 1 4 15.5V11ZM2 11h20M9 7.5c0-1.2 1-1.2 1-2.5M14 7.5c0-1.2 1-1.2 1-2.5" />
    </>
  ),
  'book-open': <path d="M12 6.5C10.5 5 8 4.5 3.5 4.5V18c4.5 0 7 .5 8.5 2 1.5-1.5 4-2 8.5-2V4.5C16 4.5 13.5 5 12 6.5ZM12 6.5V20" />,
  'chef-hat': (
    <>
      <path d="M7 14.5a4 4 0 1 1 2-7.5 4 4 0 0 1 6 0 4 4 0 1 1 2 7.5V20H7v-5.5ZM7 17.5h10" />
    </>
  ),
  'play-square': (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <path d="m10.5 9.2 4.2 2.8-4.2 2.8V9.2Z" />
    </>
  ),
  crown: <path d="M3 8.5 7.5 12 12 5l4.5 7L21 8.5 19 18H5L3 8.5ZM5.5 21h13" />,
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.8a3.3 3.3 0 0 1 0 6.4M18 14.8c2 .7 3.2 2.4 3.5 5.2" />
    </>
  ),
  heart: <path d="M12 20.5S3.5 15.5 3.5 9.2A4.7 4.7 0 0 1 12 6.5a4.7 4.7 0 0 1 8.5 2.7c0 6.3-8.5 11.3-8.5 11.3Z" />,
  target: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1" />
    </>
  ),
  trophy: <path d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0V4ZM7.5 6H4.5c0 3 1 4.5 3.3 4.8M16.5 6h3c0 3-1 4.5-3.3 4.8M12 13.5V17M8.5 20.5h7M9.5 17h5l.5 3.5h-6L9.5 17Z" />,
  flame: <path d="M12 21c-3.7 0-6.5-2.7-6.5-6.3 0-3 2-5 3.5-6.7.5-.6 1-1.8.9-3.5C12.7 5.5 15 7.8 15.5 10c.6-.6 1-1.5 1-2.5 1.3 1.8 2 3.5 2 5.5 0 4.6-3 8-6.5 8Z" />,
  timer: (
    <>
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M12 9.5v4l2.5 1.5M9.5 2.5h5M12 2.5v3.5" />
    </>
  ),
  'message-circle': <path d="M20.5 11.5a8.5 8.5 0 0 1-12.6 7.4L3.5 20.5l1.6-4.2A8.5 8.5 0 1 1 20.5 11.5Z" />,
  video: (
    <>
      <rect x="2.5" y="6" width="13" height="12" rx="2.5" />
      <path d="m15.5 10.5 6-3.5v10l-6-3.5" />
    </>
  ),
  camera: (
    <>
      <path d="M3.5 8.5a2 2 0 0 1 2-2H8l1.5-2.5h5L16 6.5h2.5a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V8.5Z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  scale: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
      <path d="M8 9.5a6 6 0 0 1 8 0M12 9.5l1.5-1.8" />
    </>
  ),
  'shield-check': <path d="M12 3 4.5 6v5.5c0 4.5 3 8 7.5 9.5 4.5-1.5 7.5-5 7.5-9.5V6L12 3ZM8.8 12l2.2 2.2 4.2-4.4" />,
  star: <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8L12 3.5Z" />,
  sparkles: <path d="M10 4.5 11.7 9 16 10.7 11.7 12.4 10 17l-1.7-4.6L4 10.7 8.3 9 10 4.5ZM18 3.5v4M16 5.5h4M18.5 15v4M16.5 17h4" />,
  brain: <path d="M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3.2 3.2 0 0 0 2.5 5A3 3 0 0 0 12 19V5.5A2.2 2.2 0 0 0 9 4.5ZM15 4.5a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3.2 3.2 0 0 1-2.5 5A3 3 0 0 1 12 19" />,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />,
  droplet: <path d="M12 3.5c3.5 4 6 7 6 10.5a6 6 0 0 1-12 0c0-3.5 2.5-6.5 6-10.5Z" />,
  footprints: <path d="M8 3.5c-1.7 0-3 1.8-3 4.5 0 2 .8 3 .8 4.5V14h4.5v-1.5c0-1.5.7-2.5.7-4.5 0-2.7-1.3-4.5-3-4.5ZM5.8 16.5h4.5M16 9c-1.7 0-3 1.8-3 4.5 0 2 .8 3 .8 4.5v1.5h4.5V18c0-1.5.7-2.5.7-4.5C19 10.8 17.7 9 16 9ZM13.8 21.5h4.5" />,
  activity: <path d="M3 12h4l2.5-7 5 14 2.5-7h4" />,
  zap: <path d="M13 2.5 5 13.5h6l-1 8 8-11h-6l1-8Z" />,
  leaf: <path d="M5 19c0-8 4-14 15-14 0 10-5 15-12 15M5 19c2-5 5-8 9-10" />,
  'graduation-cap': <path d="m2.5 9.5 9.5-5 9.5 5-9.5 5-9.5-5ZM6.5 12v4.5c0 1.2 2.5 2.5 5.5 2.5s5.5-1.3 5.5-2.5V12M21.5 9.5v6" />,
};

export const PLAN_ICON_KEYS = Object.keys(PLAN_ICONS);
const FALLBACK = 'star';

/** One plan icon, drawn at `size` px. An unknown key draws the fallback star. */
export function PlanIcon({ name, size = 24 }: { name: string; size?: number }) {
  const body = PLAN_ICONS[name] ?? PLAN_ICONS[FALLBACK];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {body}
    </svg>
  );
}
