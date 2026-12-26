import { useWindowDimensions } from 'react-native';
import { isLargeText, isStackedRows } from './large-text';

/** True at accessibility text sizes (fontScale >= 1.5): the screens stack their rows and grids. */
export function useLargeText(): boolean {
  return isLargeText(useWindowDimensions().fontScale);
}

/** True from font scale 1.1: the Workout Summary's exercise rows stack. */
export function useStackedRows(): boolean {
  return isStackedRows(useWindowDimensions().fontScale);
}
