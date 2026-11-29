import s from './site.module.css';

/** "btn sm" → the module's class names for btn and sm. The site's markup keeps the mockup's class names this way. */
export function cx(names: string): string {
  return names
    .split(/\s+/)
    .filter(Boolean)
    .map((n) => s[n] ?? n)
    .join(' ');
}
