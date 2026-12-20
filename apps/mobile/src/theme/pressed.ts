import type { StyleProp, ViewStyle } from 'react-native';
import { pressedOpacity } from '@/theme/theme';

/**
 * A Pressable style that fades to the shared pressed opacity while held (audit D5), so every tappable shows the tap
 * landed. Opacity only, so it is the same with Reduce Motion.
 */
export function withPressed(style: StyleProp<ViewStyle>) {
  return ({ pressed }: { pressed: boolean }) => [style, pressed && { opacity: pressedOpacity }];
}
