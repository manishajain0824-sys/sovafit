import s from './r7/r7.module.css';

/** "btn sm" → the module's class names for btn and sm. Used by the forms and the legal pages. */
export function cx(names: string): string {
  return names
    .split(/\s+/)
    .filter(Boolean)
    .map((n) => s[n] ?? n)
    .join(' ');
}
