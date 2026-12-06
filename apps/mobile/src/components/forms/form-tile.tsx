// The Today tile for a form from the coach (board QN6): at the top of Today, in the style of the tasks tile. "New form
// from Luca · Initial client interview · About 10 min · 4 sections · Start"; once started "Form from Luca · 2 of 4
// sections done · Continue" with a progress bar. Gone once she sends it.
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoachAvatar } from '@/components/coach-avatar';
import { HERO_RADIUS } from '@/components/today/today-cards';
import { aboutLine, doneLine, tileFromLine, type FormTile } from '@/lib/forms-logic';
import { palette, pressedOpacity, smallPrimary } from '@/theme/theme';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';
import { ClockIcon } from './form-icons';

export function FormTileCard({
  tile,
  coach,
  coachName,
  coachAvatarUrl,
}: {
  tile: FormTile;
  coach: string | null;
  coachName: string | null;
  coachAvatarUrl: string | null;
}) {
  const { text, space, lift } = useTheme();
  const router = useRouter();
  const total = tile.doc.sections.length;
  const open = () => router.push({ pathname: '/form/[id]', params: { id: tile.id } });
  const action = tile.started ? 'Continue' : 'Start';
  return (
    <Pressable
      testID="today-form"
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={`${tileFromLine(coach, tile.started)}: ${tile.name}. ${tile.started ? doneLine(tile.progress, total) : aboutLine(tile.doc)}`}
      accessibilityHint={tile.started ? 'Opens the form where you left off' : 'Opens the form'}
      style={({ pressed }) => [styles.tile, { borderRadius: HERO_RADIUS }, lift(), pressed && styles.pressed]}
    >
      <View style={[styles.row, { padding: space[4], gap: space[3] }]}>
        <View style={[styles.flex, { gap: 6 }]}>
          <View style={[styles.row, { gap: space[2] }]}>
            <CoachAvatar name={coachName || 'Coach'} url={coachAvatarUrl} size={24} />
            <Text style={[text('caption'), styles.from]}>{tileFromLine(coach, tile.started)}</Text>
          </View>
          <Text testID="today-form-title" style={[text('sectionHeading'), styles.title]}>
            {tile.name}
          </Text>
          {tile.started ? (
            <Text testID="today-form-progress" style={[text('caption'), styles.meta]}>
              {doneLine(tile.progress, total)}
            </Text>
          ) : (
            <View style={[styles.row, { gap: 4 }]}>
              <ClockIcon size={14} color={palette.text2} />
              <Text style={[text('caption'), styles.meta]}>{aboutLine(tile.doc)}</Text>
            </View>
          )}
        </View>
        <View testID="today-form-action" style={[styles.action, { paddingHorizontal: space[4.5] }]} {...hiddenA11y}>
          <Text style={[text('button'), styles.actionText]}>{action}</Text>
        </View>
      </View>
      {tile.started ? (
        <View style={[styles.barWrap, { paddingHorizontal: space[4], paddingBottom: space[3.5] }]}>
          <View style={styles.bar}>
            <View style={[styles.barFill, { width: `${(Math.min(tile.progress, total) / total) * 100}%` }]} />
          </View>
        </View>
      ) : null}
    </Pressable>
  );
}

const hiddenA11y = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: pressedOpacity },
  tile: { backgroundColor: palette.card, overflow: 'hidden' },
  from: { fontFamily: fontFamilyFor('sans', 700), color: palette.text2 },
  title: { color: palette.text, fontFamily: fontFamilyFor('sans', 800), fontSize: 18 },
  meta: { fontFamily: fontFamilyFor('sans', 700), color: palette.text },
  action: {
    minHeight: 44,
    borderRadius: 22,
    // The tile's one main action: copper (UI rules §2.1).
    backgroundColor: smallPrimary,
    justifyContent: 'center',
  },
  actionText: { color: palette.onPrimary },
  barWrap: { flexDirection: 'row' },
  bar: { flex: 1, height: 6, borderRadius: 3, backgroundColor: palette.fill, overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: palette.meter },
});
