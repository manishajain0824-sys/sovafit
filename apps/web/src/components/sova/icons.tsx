// Small stroke icons for Sova's drawer (drawing v3).
const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const PlusIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...S}><path d="M12 5v14M5 12h14" /></svg>
);
export const CloseIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...S}><path d="M6 6l12 12M18 6L6 18" /></svg>
);
export const UpIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...S}><path d="M12 19V5M6 11l6-6 6 6" /></svg>
);
export const ChevronIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...S}><path d="M9 6l6 6-6 6" /></svg>
);
export const EyeIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" {...S}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
);
export const WarnIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" {...S}><path d="M12 3l10 18H2L12 3z" /><path d="M12 10v5M12 18v.01" /></svg>
);
/** "Turned off AI": a circle with a slash (drawing switch-v2). */
export const OffIcon = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...S} strokeWidth={2.2}><circle cx="12" cy="12" r="8.5" /><path d="M6 6l12 12" /></svg>
);
export const LockIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" {...S}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
);
/** Thumbs for "Helpful" and "Not helpful" (drawing free-v1). */
const THUMB = 'M7 11v9H4v-9zM7 11l4-8c2 0 2.5 1.5 2.5 3L13 9h6c1 0 2 1 1.7 2.3l-1.5 7c-.2 1-1 1.7-2 1.7H7';
export const ThumbUpIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...S}><path d={THUMB} /></svg>
);
export const ThumbDownIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...S}><g transform="rotate(180 12 12)"><path d={THUMB} /></g></svg>
);
