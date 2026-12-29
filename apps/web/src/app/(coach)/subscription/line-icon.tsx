const ICONS: Record<'waiting' | 'failed' | 'stopped' | 'point', string> = {
  waiting: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3.2 2',
  failed: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7.5V13M12 16.5h.01',
  stopped: 'm5 12.5 4.5 4.5L19 7.5',
  point: 'm5 12.5 4.5 4.5L19 7.5',
};
export function Icon({ name, size = 20 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={ICONS[name]} />
    </svg>
  );
}
