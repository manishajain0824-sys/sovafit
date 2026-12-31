// Add food's Recent / Favorites / Assigned / Saved as one bar (approved picture, 30 Dec): four equal parts, icon above
// the word, the picked part filled with the brand colour, the assigned count as a badge on the clipboard. At the largest
// text sizes the same bar is 2 by 2.
import { colors } from '@caltracker/design-tokens';
import type { ColorValue } from 'react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { LOG_CHIPS, type LogTab } from '../../lib/log-meal-logic';
import { useLargeText } from '@/lib/use-large-text';
import { pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font } from './food-type';
import { RecipeTabIcon } from './recipe-tab-icons';

type Tab = (typeof LOG_CHIPS)[number]['key'];

const ICON_SIZE = 22;

function TabIcon({ tab, color }: { tab: Tab; color: ColorValue }) {
  // "Assigned" is the From coach icon of the Recipes tabs.
  if (tab === 'assigned') return <RecipeTabIcon tab="coach" color={color} size={ICON_SIZE} />;
  return (
    <Svg width={ICON_SIZE} height={ICON_SIZE} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
      {tab === 'search' ? (
        <>
          <Circle cx={12} cy={12} r={8.5} />
          <Path d="M12 7.5V12l3 2" />
        </>
      ) : tab === 'favorites' ? (
        <Path d="M12 19.5S4.5 15 4.5 9.7A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7.5 1.7C19.5 15 12 19.5 12 19.5z" />
      ) : (
        <Path d="M7 4.5h10a.8.8 0 0 1 .8.8V20L12 16l-5.8 4V5.3a.8.8 0 0 1 .8-.8z" />
      )}
    </Svg>
  );
}

export function FoodTabBar({ value, assigned, onPick }: { value: LogTab; assigned: number; onPick: (tab: Tab) => void }) {
  const { scheme } = useTheme();
  const c = colors[scheme];
  const large = useLargeText();
  return (
    <View style={[styles.bar, { backgroundColor: c.fill, borderColor: c.border }, large && styles.twoByTwo]} accessibilityRole="radiogroup" accessibilityLabel="Show">
      {LOG_CHIPS.map(({ key, label }) => {
        const on = value === key;
        const ink = on ? c.onPrimary : c.text2;
        const count = key === 'assigned' ? assigned : 0;
        return (
          <Pressable
            key={key}
            testID={`add-tab-${key}`}
            accessibilityRole="button"
            accessibilityLabel={count > 0 ? `Assigned, ${count} from your coach` : label}
            accessibilityState={{ selected: on }}
            onPress={() => onPick(key)}
            style={({ pressed }) => [styles.part, large && styles.half, { backgroundColor: on ? c.primary : 'transparent' }, pressed && { opacity: pressedOpacity }]}
          >
            <View>
              <TabIcon tab={key} color={ink} />
              {count > 0 ? (
                // The ring is the colour behind the icon, so the badge reads as cut out of it. The number on the picked tab
                // is copperText: primary is never a text colour (same slate in Light, near the same orange in Dark).
                <Text
                  testID="add-tab-assigned-badge"
                  maxFontSizeMultiplier={1}
                  style={[font(800, 11), styles.badge, { backgroundColor: on ? c.onPrimary : c.primary, color: on ? c.copperText : c.onPrimary, borderColor: on ? c.primary : c.fill }]}
                >
                  {count > 9 ? '9+' : String(count)}
                </Text>
              ) : null}
            </View>
            <Text style={[font(700, 13), styles.word, { color: ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', marginTop: 12, padding: 4, borderWidth: 1, borderRadius: 20 },
  twoByTwo: { flexWrap: 'wrap' },
  part: { flex: 1, minHeight: 58, borderRadius: 16, paddingHorizontal: 2, paddingVertical: 6, alignItems: 'center', justifyContent: 'center', gap: 4 },
  half: { flexBasis: '50%', flexGrow: 0 },
  word: { alignSelf: 'stretch', textAlign: 'center' },
  // overflow hidden: iOS rounds a Text's fill only when it clips.
  badge: { position: 'absolute', left: 13, top: -7, minWidth: 21, height: 21, borderRadius: 10.5, borderWidth: 2, paddingHorizontal: 3, lineHeight: 17, textAlign: 'center', overflow: 'hidden' },
});
