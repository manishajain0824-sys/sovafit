import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { PlanSlotState } from '@caltracker/shared';
import { font, foodText } from '@/components/food/food-type';
import { CheckIcon, ReplacedIcon, ShuffleIcon } from '@/components/food/plan-parts';
import { palette } from '@/theme/theme';

/** The "not logged" mark (mockup #none icon): a 15 pt circle, stroke 2.6 in a 24 box, 3.2 on / 3.2 off, round caps. */
export function NotLoggedIcon() {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Circle cx={12} cy={12} r={7} fill="none" stroke={palette.text2} strokeWidth={2.6} strokeDasharray="3.2 3.2" strokeLinecap="round" />
    </Svg>
  );
}

/** One grid cell: green tick (as planned), Replace (swapped in plan), Shuffle (something else), dotted outline (not logged), dash (free). */
export function Mark({ state, small }: { state: PlanSlotState | 'upcoming'; small?: boolean }) {
  const box = small ? styles.markSmall : styles.cellBox;
  const label = state === 'as_planned' ? 'As planned' : state === 'swapped' ? 'Swapped in plan' : state === 'other' ? 'Something else' : state === 'not_logged' ? 'Not logged' : state === 'upcoming' ? 'Coming up' : 'Free day';
  const inner =
    state === 'as_planned' ? <CheckIcon size={small ? 13 : 15} /> : state === 'swapped' ? <ReplacedIcon size={small ? 15 : 17} /> : state === 'other' ? <ShuffleIcon size={small ? 15 : 17} /> : state === 'free' || state === 'upcoming' ? <Text style={[font(700, 13), foodText.muted]}>–</Text> : state === 'not_logged' ? <NotLoggedIcon /> : null;
  const fill = state === 'as_planned' ? { backgroundColor: palette.successBg } : state === 'swapped' || state === 'other' ? { backgroundColor: palette.fill, borderWidth: 1, borderColor: palette.line } : null;
  return (
    <View style={[box, fill]} accessible accessibilityLabel={label}>
      {inner}
    </View>
  );
}

const styles = StyleSheet.create({
  cellBox: { flex: 1, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  markSmall: { width: 22, height: 22, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
});
