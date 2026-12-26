import { StyleSheet, View } from 'react-native';
import { palette } from '@/theme/theme';

/**
 * A 1 pt row divider in the theme's faint `divider` colour, drawn as its own little view along an edge of its parent
 * (which must not clip it away). Used instead of per-side border colours, which iOS could draw in the wrong theme after
 * a re-render (thick dark lines in Light; build 13 review). `inset`: starts after the row's left padding, like iOS
 * grouped lists. `edge`: which side of the parent it runs along.
 */
export function Divider({
  edge = 'bottom',
  inset = 0,
  insetEnd = 0,
  thickness = 1,
}: {
  edge?: 'top' | 'bottom' | 'left' | 'right';
  inset?: number;
  /** Room at the right end of a horizontal line (Today's done card: the same as `inset`). */
  insetEnd?: number;
  /** The line's width; StyleSheet.hairlineWidth for the thin lines inside a compact card (workout preview). */
  thickness?: number;
}) {
  const horizontal = edge === 'top' || edge === 'bottom';
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[styles.line, horizontal ? { left: inset, right: insetEnd, height: thickness, [edge]: 0 } : { top: inset, bottom: 0, width: thickness, [edge]: 0 }]}
    />
  );
}

const styles = StyleSheet.create({
  line: { position: 'absolute', backgroundColor: palette.divider },
});
