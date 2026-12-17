import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight } from '@/components/today/icons';
import { AccentEdge } from '@/components/ui/accent-edge';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

export const PHOTOS_HREF = '/progress-detail/photos' as const;

/**
 * The You tab's "Progress photos" card: opens Progress photos. No reads here (the screen loads them), so the You tab
 * stays as fast as before. The accent edge is the palette's accent (Dark copper, Light deep slate).
 */
export function ProgressPhotosCard() {
  const { text, space, radius, colors, lift } = useTheme();
  const router = useRouter();
  return (
    <Pressable
      testID="you-photos-open"
      accessibilityRole="button"
      accessibilityLabel="Progress photos. Private check-in photos for you and your coach."
      accessibilityHint="Opens progress photos"
      onPress={() => router.push(PHOTOS_HREF)}
      style={({ pressed }) => [styles.card, { borderRadius: radius.card, padding: space[4], gap: space[1], paddingLeft: space[4] + 4 }, lift(), pressed && { opacity: pressedOpacity }]}
    >
      <AccentEdge radius={radius.card} width={4} tint={colors.copperText} />
      <View style={styles.head}>
        <Text style={[text('caption'), styles.overline, { color: colors.copperText }]}>Progress photos</Text>
        <ChevronRight color={colors.text2} size={16} />
      </View>
      <Text style={[text('body'), styles.muted]}>Front, side and back check-ins. Only you and your coach see them.</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: palette.card, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  overline: { textTransform: 'uppercase', letterSpacing: 1.1, fontFamily: fontFamilyFor('sans', 800) },
  muted: { color: palette.text2 },
});
