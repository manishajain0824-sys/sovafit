import { colors, hexAlpha, type ThemeName } from '@caltracker/design-tokens';
import { START } from './android-start';
import { REFRESH_DARK } from './dark-refresh';
import { REFRESH_LIGHT } from './light-refresh';

/** Without these Android uses its own teal. The highlight sits behind the text, so it is see-through. */
export function selectionPropsFor(scheme: ThemeName, darkRefresh = true) {
  const mark = scheme === 'light' ? REFRESH_LIGHT.primary : darkRefresh ? REFRESH_DARK.primary : colors.dark.primary;
  return { selectionColor: hexAlpha(mark, 0.35), cursorColor: mark, selectionHandleColor: mark };
}

// Android's theme is fixed when the code starts (a change restarts it), so one constant is enough.
export const selectionProps = selectionPropsFor(START.scheme, START.darkRefresh);
