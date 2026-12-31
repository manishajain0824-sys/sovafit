import { StyleSheet, View, type ColorValue } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { palette } from '@/theme/theme';

// The tab bar icons (TH2–TH4 boards): thin outline icons in the tab's tint (copper when active, secondary text when
// not), with a short copper bar above the active one. Decorative: the tab button carries the label.

export type TabIconName = 'today' | 'workouts' | 'community' | 'food' | 'progress';

function Glyph({ name }: { name: TabIconName }) {
  switch (name) {
    case 'today':
      return (
        <>
          <Circle cx={12} cy={12} r={4} />
          <Path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
        </>
      );
    case 'workouts':
      return <Path d="M6.5 7v10M3.5 9.5v5M17.5 7v10M20.5 9.5v5M6.5 12h11" />;
    case 'community':
      return (
        <>
          <Circle cx={12} cy={8} r={3} />
          <Circle cx={5} cy={10} r={2.2} />
          <Circle cx={19} cy={10} r={2.2} />
          <Path d="M7 19c0-2.8 2.2-5 5-5s5 2.2 5 5M2 18c0-2 1.3-3.5 3-3.8M22 18c0-2-1.3-3.5-3-3.8" />
        </>
      );
    case 'food':
      return (
        <>
          <Path d="M12 7c-1.5-1.6-5-2-6.5.5S5 15 7 18s3.5 2.5 5 1.6c1.5.9 3 1.4 5-1.6s3-8 1.5-10.5S13.5 5.4 12 7z" />
          <Path d="M12 7c0-2 1-3.5 2.5-4" />
        </>
      );
    case 'progress':
      return <Path d="M3 17l6-6 4 4 8-8M15 7h6v6" />;
  }
}

/** `mark` false hides the active mark (while a finger drags across the bar, components/glass-tab-bar.tsx). */
export function TabIcon({ name, focused, color, mark = true }: { name: TabIconName; focused: boolean; color: ColorValue; mark?: boolean }) {
  return (
    <View style={styles.slot} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {focused && mark ? <View style={styles.bar} testID={`tab-active-${name}`} /> : null}
      <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={focused ? 2.2 : 1.8} strokeLinecap="round" strokeLinejoin="round">
        <Glyph name={name} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  slot: { width: 56, height: 30, alignItems: 'center', justifyContent: 'flex-end' },
  // The copper mark over the active tab (brand: graphics only, never text).
  bar: { position: 'absolute', top: -6, width: 28, height: 3, borderRadius: 2, backgroundColor: palette.brand },
});
