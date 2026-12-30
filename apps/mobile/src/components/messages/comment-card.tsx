import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { accentSmall } from '@caltracker/design-tokens';
import { leftEdgeLine, painterCardStyle } from '@/components/ui/painter-style';
import { CHAT_SCALE, isLargeText } from '@/lib/chat-format';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const RADIUS = 16;

/** A coach's comment on one of the client's workouts, inline in the chat; tapping opens that workout's summary. */
export function CommentCard({ title, body, time, onPress }: { title: string; body: string; time: string; onPress: () => void }) {
  const { text, scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  const a = accentSmall[scheme];
  const edge = leftEdgeLine(RADIUS - 1, a.lineWidth, a.line);
  return (
    <Pressable
      testID="coach-workout-comment"
      accessibilityRole="button"
      accessibilityLabel={`Comment on your workout, ${title}: ${body}`}
      accessibilityHint="Opens the workout"
      onPress={onPress}
      style={({ pressed }) => [painterCardStyle('l1', scheme), styles.card, isLargeText(fontScale) && styles.cardLarge, pressed && { opacity: pressedOpacity }]}
    >
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundImage: `linear-gradient(90deg, ${a.gradientFrom}, ${a.gradientTo} ${Math.round(a.gradientEnd * 100)}%)` }]} />
      <View pointerEvents="none" style={edge.clip}>
        <View style={edge.line} />
      </View>
      <Text style={[text('sectionHeading'), styles.kicker]} maxFontSizeMultiplier={CHAT_SCALE.small}>Comment on your workout</Text>
      <Text style={[text('sectionHeading'), styles.title]} maxFontSizeMultiplier={CHAT_SCALE.words}>{title}</Text>
      <Text style={[text('body'), styles.body]} maxFontSizeMultiplier={CHAT_SCALE.words}>{`“${body}”`}</Text>
      <Text style={[text('caption'), styles.time]} maxFontSizeMultiplier={CHAT_SCALE.small}>{time}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { alignSelf: 'flex-start', maxWidth: '78%', gap: 2, paddingTop: 10, paddingRight: 12, paddingBottom: 8, paddingLeft: 16, borderRadius: RADIUS },
  cardLarge: { maxWidth: '92%' },
  kicker: { fontSize: 12, lineHeight: 16, textTransform: 'uppercase', letterSpacing: 0.96, color: palette.text2 },
  title: { fontSize: 16, lineHeight: 20 },
  body: { fontSize: 14, lineHeight: 19 },
  time: { alignSelf: 'flex-end', fontSize: 11, lineHeight: 13, color: palette.text2 },
});
