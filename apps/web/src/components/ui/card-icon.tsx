const ICONS = {
  training: 'M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10',
  highlights: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z',
  tasks: 'M9 11l3 3 8-8M20 12v7H4V5h11',
  body: 'M4 18l5-6 4 3 7-9M4 21h16',
  updates: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  program: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  goal: 'M6 21V4M6 5h11l-2 4 2 4H6',
  flags: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6',
  notes: 'M5 4h14v16H5zM9 9h6M9 13h6',
} as const;

/** The small icon box at the start of an Overview card's title row (decoration: the title says the same). */
export function CardIcon({ name }: { name: keyof typeof ICONS }) {
  return (
    <span data-card-icon="" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="20" height="20" focusable="false">
        <path d={ICONS[name]} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
