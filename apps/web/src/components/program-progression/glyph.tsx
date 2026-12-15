import styles from './program-progression.module.css';

export type GlyphName = 'dumbbell' | 'layers' | 'bars' | 'target' | 'calendar';

const SHAPES: Record<GlyphName, React.ReactNode> = {
  dumbbell: <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />,
  layers: <path d="M12 3l9 5-9 5-9-5 9-5zM3 12.5l9 5 9-5M3 16.5l9 5 9-5" />,
  bars: <path d="M6 20v-6M12 20V8M18 20v-9" />,
  target: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1" />
    </>
  ),
  calendar: <path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" />,
};

/** A section's outline icon in a tinted badge (the app's line style: 2 px round strokes), in the accent colour. */
export function Glyph({ name }: { name: GlyphName }) {
  return (
    <span className={styles.glyph} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
        {SHAPES[name]}
      </svg>
    </span>
  );
}
