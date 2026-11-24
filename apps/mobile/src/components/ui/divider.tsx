import { StyleSheet, View } from 'react-native';
import { palette } from '@/theme/theme';

/**
 * A 1 pt row divider in the theme's faint `divider` colour, drawn as its own little view along an edge of its parent
 * (which must not clip it away). Used instead of per-side border colours, which iOS could draw in the wrong theme after
 * a re-render (thick dark lines in Light; build 13 review). `inset`: starts after the row's left padding, like iOS
 * grouped lists. `edge`: which side of the parent it runs along.
 */
export function Divider({ edge = 'bottom', inset = 0 }: { edge?: 'top' | 'bottom' | 'left' | 'right'; inset?: number }) {
  const horizontal = edge === 'top' || edge === 'bottom';
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[styles.line, horizontal ? { left: inset, right: 0, height: 1, [edge]: 0 } : { top: inset, bottom: 0, width: 1, [edge]: 0 }]}
    />
  );
}

const styles = StyleSheet.create({
  line: { position: 'absolute', backgroundColor: palette.divider },
});
