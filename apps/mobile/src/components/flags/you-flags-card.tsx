import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { flagPins, flagTitle, openFlagsNewestFirst, type MyFlag } from '@caltracker/shared';
import { ChevronRight } from '@/components/today/icons';
import { youCardChips } from '@/lib/my-flags-logic';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { BodyFigure } from './body-figure';

export const INJURIES_HREF = '/progress-detail/injuries' as const;

/**
 * The You tab's "Injuries & limitations" card (approved mockup, screen 1): small front and back figures with a pin on
 * each open flag, the newest flags as chips, and "+ Add". The card opens the full body map; "+ Add" opens it with the
 * add sheet up.
 */
export function YouFlagsCard({ flags, loading }: { flags: readonly MyFlag[] | null; loading: boolean }) {
  const { text, space, radius, colors, lift } = useTheme();
  const router = useRouter();
  const open = openFlagsNewestFirst(flags ?? []);
  const { shown, more } = youCardChips(flags ?? []);
  const summary = open.length === 0 ? (loading ? 'Loading' : 'Nothing flagged') : open.map(flagTitle).join(', ');

  return (
    <View testID="you-flags-card" style={[styles.card, { borderRadius: radius.card, padding: space[4], gap: space[2] }, lift()]}>
      <Pressable
        testID="you-flags-open"
        accessibilityRole="button"
        accessibilityLabel={`Injuries and limitations: ${summary}`}
        accessibilityHint="Opens your body map"
        onPress={() => router.push(INJURIES_HREF)}
        style={({ pressed }) => [{ gap: space[2] }, pressed && { opacity: pressedOpacity }]}
      >
        <View style={styles.head}>
          <Text style={[text('caption'), styles.overline]}>Injuries &amp; limitations</Text>
          <ChevronRight color={colors.text2} size={16} />
        </View>
        <View style={[styles.body, { gap: space[2.5] }]}>
          <BodyFigure view="front" width={56} pins={flagPins(open, 'front')} label="Front of body" />
          <BodyFigure view="back" width={56} pins={flagPins(open, 'back')} label="Back of body" />
          <View style={[styles.flex, { gap: space[2] }]}>
            {shown.length === 0 ? (
              <Text style={[text('body'), styles.muted]} testID="you-flags-empty">
                {loading ? ' ' : 'Nothing flagged. If something hurts, add it so your coach knows.'}
              </Text>
            ) : (
              shown.map((f) => (
                <View key={f.id} style={[styles.chip, { borderRadius: radius.pill, paddingHorizontal: space[2.5], gap: space[2] }]}>
                  <Text style={[text('caption'), styles.chipText]} numberOfLines={1}>
                    {flagTitle(f)}
                  </Text>
                </View>
              ))
            )}
            {more > 0 ? <Text style={[text('caption'), styles.muted]}>{`+${more} more`}</Text> : null}
          </View>
        </View>
      </Pressable>
      <Pressable
        testID="you-flags-add"
        accessibilityRole="button"
        accessibilityLabel="Add an injury or limitation"
        onPress={() => router.push({ pathname: INJURIES_HREF, params: { add: '1' } })}
        style={({ pressed }) => [styles.add, pressed && { opacity: pressedOpacity }]}
      >
        <Text style={[text('sectionHeading'), styles.addText]}>+ Add</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: palette.card },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  overline: { textTransform: 'uppercase', letterSpacing: 1.1, color: palette.text2, fontFamily: fontFamilyFor('sans', 800) },
  body: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1, minWidth: 0 },
  muted: { color: palette.text2 },
  chip: { alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', backgroundColor: palette.fill, paddingVertical: 4 },
  chipText: { fontFamily: fontFamilyFor('sans', 700), color: palette.text, flexShrink: 1 },
  add: { minHeight: tapTarget.min, justifyContent: 'center', alignSelf: 'flex-start' },
  addText: { color: palette.copperText },
});
