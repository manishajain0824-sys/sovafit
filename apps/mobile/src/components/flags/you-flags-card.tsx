import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { flagPins, flagTitle, openFlagsNewestFirst, type MyFlag } from '@caltracker/shared';
import { Card } from '@/components/ui/card';
import { AddPill } from '@/components/ui/kit-parts';
import { ChevronRight } from '@/components/today/icons';
import { useLargeText } from '@/lib/use-large-text';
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
  const { text, space, radius, colors } = useTheme();
  const large = useLargeText();
  const router = useRouter();
  const open = openFlagsNewestFirst(flags ?? []);
  const { shown, more } = youCardChips(flags ?? []);
  const summary = open.length === 0 ? (loading ? 'Loading' : 'Nothing flagged') : open.map(flagTitle).join(', ');

  return (
    <Card variant="l1" testID="you-flags-card" style={{ gap: space[2] }}>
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
        <View style={[styles.body, large && styles.bodyStack, { gap: space[2.5] }]}>
          <View style={[styles.figures, { gap: space[2.5] }]}>
            <BodyFigure view="front" width={56} pins={flagPins(open, 'front')} label="Front of body" />
            <BodyFigure view="back" width={56} pins={flagPins(open, 'back')} label="Back of body" />
          </View>
          <View style={[styles.flex, { gap: space[2] }]}>
            {shown.length === 0 ? (
              <Text style={[text('body'), styles.muted]} testID="you-flags-empty">
                {loading ? ' ' : 'Nothing flagged. If something hurts, add it so your coach knows.'}
              </Text>
            ) : (
              shown.map((f) => (
                <View key={f.id} style={[styles.chip, large && styles.chipFull, { borderRadius: radius.pill, paddingHorizontal: space[2.5], gap: space[2] }]}>
                  <Text style={[text('caption'), styles.chipText]} numberOfLines={large ? 2 : 1}>
                    {flagTitle(f)}
                  </Text>
                </View>
              ))
            )}
            {more > 0 ? <Text style={[text('caption'), styles.muted]}>{`+${more} more`}</Text> : null}
          </View>
        </View>
      </Pressable>
      <AddPill
        testID="you-flags-add"
        label="Add"
        accessibilityLabel="Add an injury or limitation"
        onPress={() => router.push({ pathname: INJURIES_HREF, params: { add: '1' } })}
        style={styles.add}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  overline: { textTransform: 'uppercase', letterSpacing: 1.1, color: palette.text2, fontFamily: fontFamilyFor('sans', 800) },
  body: { flexDirection: 'row', alignItems: 'center' },
  bodyStack: { flexDirection: 'column', alignItems: 'stretch' },
  figures: { flexDirection: 'row', alignItems: 'center' },
  chipFull: { alignSelf: 'stretch' },
  flex: { flex: 1, minWidth: 0 },
  muted: { color: palette.text2 },
  chip: { alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', backgroundColor: palette.fill, paddingVertical: 4 },
  chipText: { fontFamily: fontFamilyFor('sans', 700), color: palette.text, flexShrink: 1 },
  add: { alignSelf: 'flex-start' },
});
