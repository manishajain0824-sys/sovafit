/**
 * Whether a screen that draws under the status bar (Today's hero photo) needs a page-colour strip behind the bar: on
 * Android, once the content has scrolled, so cards don't run under the clock and icons. iPhone is unchanged.
 */
export function statusScrimShown(os: string, underStatusBar: boolean, scrolled: number): boolean {
  return os === 'android' && underStatusBar && scrolled > 0;
}
