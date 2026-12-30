import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { cardLevels, shadow } from '@caltracker/design-tokens';
import { chatGlow } from '@/components/ui/painter-coach';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

// What both chats share of the cleaner look (pictures 2, 5 and 6): the header, the page's glows and the day pill.

/** The two soft glows of the chat page: top right and bottom left. First child of the list's own box. */
export function ChatBackdrop() {
  const { scheme } = useTheme();
  const glow = chatGlow(scheme);
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.backdrop}>
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="chat-glow" cx="0.5" cy="0.5" r="0.5">
            <Stop offset="0" stopColor={glow.color} stopOpacity={glow.opacity} />
            <Stop offset="0.7" stopColor={glow.color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx="100%" cy="0%" rx="120%" ry="60%" fill="url(#chat-glow)" />
        <Ellipse cx="0%" cy="100%" rx="90%" ry="50%" fill="url(#chat-glow)" />
      </Svg>
    </View>
  );
}

/** "Today", "Yesterday" or a date, in a small pill between the messages. */
export function DayPill({ label }: { label: string }) {
  const { text, scheme } = useTheme();
  return (
    <View style={[styles.day, { boxShadow: shadow.sm[scheme] }]}>
      <Text style={[text('caption'), styles.dayText]}>{label}</Text>
    </View>
  );
}

/** The line under the header: a view, not a border (iOS draws per-side border colours wrong after a theme change). */
export function HeaderLine() {
  const { scheme } = useTheme();
  return <View style={[styles.line, { backgroundColor: cardLevels[scheme].heroBorder }]} />;
}

export const chatHeader = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: palette.card },
  // Back is a plain arrow here: no circle, edge or shadow.
  back: { width: 36, height: 36, backgroundColor: 'transparent', borderWidth: 0, boxShadow: [] },
  name: { fontSize: 17, lineHeight: 21 },
  sub: { fontSize: 13, lineHeight: 17, color: palette.text2 },
});

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden', backgroundColor: palette.bg },
  day: { alignSelf: 'center', backgroundColor: palette.card, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3, marginTop: 8, marginBottom: 4 },
  dayText: { fontSize: 12, fontFamily: fontFamilyFor('sans', 700), color: palette.text2 },
  line: { height: 1.5 },
});
