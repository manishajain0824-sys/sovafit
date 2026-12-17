import { useWindowDimensions } from 'react-native';
import { isLargeText } from './large-text';

/** True at accessibility text sizes (fontScale >= 1.5): the screens stack their rows and grids. */
export function useLargeText(): boolean {
  return isLargeText(useWindowDimensions().fontScale);
}
