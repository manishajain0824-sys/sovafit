/** Small line icons for the rail and the phone bar. Decorative: the label beside each says what it is. */
const PATHS = {
  home: 'M3 11 12 4l9 7M5 10v10h5v-6h4v6h5V10',
  business: 'M4 20V10m6 10V4m6 16v-7m4 7H2',
  support: 'M4 5h16v11H9l-5 4z',
  billing: 'M3 6h18v12H3zM3 10h18',
  content: 'M5 4h11l3 3v13H5zM9 11h6M9 15h6',
  health: 'M3 12h4l2-6 4 12 2-6h6',
  growth: 'M4 17l6-6 4 4 6-8M14 7h6v6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
} as const;

export type IconName = keyof typeof PATHS;

export function NavIcon({ name }: { name: IconName }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
