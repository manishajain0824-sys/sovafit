import type { TaskMeta } from '@caltracker/shared';

/** Small line icons for a task's meta line and its tick (decorative: the text says the same). */
const svg = (size: number, children: React.ReactNode) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {children}
  </svg>
);

export function TaskMetaIcon({ icon }: { icon: TaskMeta['icon'] }) {
  if (icon === 'warning') return svg(14, <><path d="M12 3 2 21h20L12 3z" /><path d="M12 10v5" /><path d="M12 18h.01" /></>);
  if (icon === 'repeat') return svg(14, <><path d="M17 2l4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15" /><path d="M7 22l-4-4 4-4" /><path d="M21 13v2a3 3 0 0 1-3 3H3" /></>);
  if (icon === 'calendar') return svg(14, <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18" /><path d="M8 3v4" /><path d="M16 3v4" /></>);
  return null;
}

export function CheckIcon({ size = 14 }: { size?: number }) {
  return svg(size, <path d="M5 12.5l4.5 4.5L19 7.5" />);
}
