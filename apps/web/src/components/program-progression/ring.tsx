import styles from './program-progression.module.css';

const R = 42;
const C = 2 * Math.PI * R;

/** The program ring: `percent` of the circle in the accent, the rest a quiet track. The centre is the caller's. */
export function ProgressRing({ percent, children, label, size }: { percent: number; children: React.ReactNode; label: string; size?: number }) {
  const filled = (Math.min(Math.max(percent, 0), 100) / 100) * C;
  return (
    <div className={styles.ring} style={size ? { width: size } : undefined} role="img" aria-label={label}>
      <svg viewBox="0 0 100 100" className={styles.ringSvg} aria-hidden="true">
        <circle cx="50" cy="50" r={R} className={styles.ringTrack} />
        <circle cx="50" cy="50" r={R} className={styles.ringArc} strokeDasharray={`${filled} ${C}`} transform="rotate(-90 50 50)" />
      </svg>
      <div className={styles.ringCentre}>{children}</div>
    </div>
  );
}
