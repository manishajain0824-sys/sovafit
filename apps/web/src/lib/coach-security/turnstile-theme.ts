/** The public site pins Light or Dark on <html data-sf-theme>; with nothing pinned it follows the device. */
export function siteTurnstileTheme(pinned: string | null, deviceIsDark: boolean): 'light' | 'dark' {
  if (pinned === 'dark' || pinned === 'light') return pinned;
  return deviceIsDark ? 'dark' : 'light';
}
