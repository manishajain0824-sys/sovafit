import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import type { Appearance } from '@caltracker/design-tokens';
import { ANDROID_MATCH_HINT, APPEARANCE_OPTIONS } from '@/theme/appearance';
import { palette, pressedOpacity } from '@/theme/theme';
import { useAppearance } from '@/theme/use-appearance';
import { Divider } from '@/components/ui/divider';
import { ACCOUNT_ROW_MIN, accountListCard, accountTickColor } from '@/components/ui/painter-account';
import { useTheme } from '@/theme/use-theme';

const ICON: Record<Appearance, string[]> = {
  system: ['M7 3h10a2.5 2.5 0 0 1 2.5 2.5v13A2.5 2.5 0 0 1 17 21H7a2.5 2.5 0 0 1-2.5-2.5v-13A2.5 2.5 0 0 1 7 3z', 'M11 18h2'],
  light: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4'],
  dark: ['M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z'],
};

/**
 * Appearance on Profile (TH7): three rows, Match my phone (the default) / Light / Dark, the chosen one with a copper ✓.
 * One tap applies it at once (no Save) and it's remembered on this phone. On Android, a change of theme restarts the app's
 * code into it and comes back here (theme/android-theme.ts).
 */
export function AppearanceList() {
  const { text, space, colors, scheme } = useTheme();
  const [value, set] = useAppearance();
  const hint = Platform.OS === 'android' ? ANDROID_MATCH_HINT : APPEARANCE_OPTIONS.find((o) => o.value === 'system')?.hint;
  return (
    <View style={{ gap: 6 }}>
      <View style={accountListCard(scheme)} accessibilityRole="radiogroup" accessibilityLabel="Appearance">
        {APPEARANCE_OPTIONS.map((o, i) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              testID={`appearance-${o.value}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={o.label}
              onPress={() => set(o.value)}
              style={({ pressed }) => [styles.row, { gap: space[3], paddingHorizontal: space[3] }, pressed && styles.pressed]}
            >
              {i > 0 ? <Divider edge="top" inset={space[3]} /> : null}
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={colors.text2} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
                {o.value === 'system' ? <Rect x={7} y={3} width={10} height={18} rx={2.5} /> : null}
                {ICON[o.value].slice(o.value === 'system' ? 1 : 0).map((d) => (
                  <Path key={d} d={d} />
                ))}
              </Svg>
              <Text style={[text('sectionHeading'), styles.label]}>{o.label}</Text>
              {on ? (
                <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={accountTickColor(scheme)} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" testID={`appearance-${o.value}-on`}>
                  <Path d="M5 12.5l4.5 4.5L19 7.5" />
                </Svg>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      {hint ? <Text style={[text('caption'), styles.hint]}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: ACCOUNT_ROW_MIN },
  label: { flex: 1, fontSize: 16 },
  hint: { color: palette.text2, paddingHorizontal: 4 },
  pressed: { opacity: pressedOpacity },
});
