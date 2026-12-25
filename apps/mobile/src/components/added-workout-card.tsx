// A workout the client added to their own rest day (approved 24 Dec 2026), on the Workouts tab. Before its day: the rest
// day's hero card with its name, what is in it, View and Remove. On its day: the normal day card, with Remove until it is
// started (its session's own card takes over then).
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { Button, Card } from '@/components/ui';
import { buttonPair } from '@/components/ui/button-pair';
import { TrashIcon } from '@/components/ui/icons';
import { AddPill } from '@/components/ui/kit-parts';
import { CardPhoto, useCardPhoto } from '@/components/ui/card-photo';
import { Overline } from '@/components/today/parts';
import { WORKOUTS_UNREAD, type AddedCardView, type AddedWorkout } from '@/lib/added-workouts-logic';
import type { WorkoutPhoto } from '@/lib/workout-photos';
import { keepTailTogether, planMeta } from '@/lib/workouts-plan';
import { elevatedFill, onPhoto, palette, photoTextShadow, pillFill, pressedOpacity, radius, TITLE_MAX_SCALE } from '@/theme/theme';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';

/** The white pill of the drawing (View, Remove): History's look. `trash`: Remove's icon, in the colour of its word. */
function WhitePill({ trash = false, label, spoken, testID, onPress, disabled = false, onPhoto: overPhoto = false }: { trash?: boolean; label: string; spoken: string; testID: string; onPress: () => void; disabled?: boolean; onPhoto?: boolean }) {
  const { text, space, lift, restyled } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.pill,
        restyled && styles.whitePill,
        !overPhoto && lift('button'),
        overPhoto && styles.photoPill,
        { paddingHorizontal: space[4.5], gap: overPhoto ? 6 : space[2] },
        (pressed || disabled) && styles.pressed,
      ]}
    >
      {trash ? <TrashIcon size={overPhoto ? 16 : 17} color={overPhoto ? onPhoto.text : palette.ink} /> : null}
      <Text numberOfLines={1} style={[text('sectionHeading'), styles.pillWord, overPhoto && styles.onPhotoInk]}>
        {label}
      </Text>
    </Pressable>
  );
}

type Actions = { added: AddedWorkout; view: AddedCardView; heading: string; removing: boolean; onView: () => void; onRemove: () => void };

/** Before its day, or when the original was deleted (then only Remove). */
export function AddedHeroCard({ added, view, heading, removing, onView, onRemove }: Actions) {
  const { text, space, colors } = useTheme();
  return (
    <Card variant="hero" testID={`added-card-${added.id}`} style={{ padding: space[4.5], gap: space[2] }}>
      <Overline color={colors.copperText}>{heading}</Overline>
      <Text style={text('screenTitle')} maxFontSizeMultiplier={TITLE_MAX_SCALE}>
        {keepTailTogether(view.name)}
      </Text>
      {view.line !== null ? (
        <Text testID={`added-line-${added.id}`} style={[text('body'), styles.muted]}>
          {view.line}
        </Text>
      ) : null}
      <View style={[styles.row, styles.wrap, { gap: space[2.5], marginTop: space[2] }]}>
        {view.canView ? <WhitePill label="View" spoken={`View ${view.name}`} testID={`added-view-${added.id}`} onPress={onView} disabled={removing} /> : null}
        <WhitePill trash label="Remove" spoken={`Remove ${view.name}`} testID={`added-remove-${added.id}`} onPress={onRemove} disabled={removing} />
      </View>
    </Card>
  );
}

/** A day that would be a rest day, when what the client added to it couldn't be read: neither is said. */
export function AddedUnreadCard({ heading, onAdd }: { heading: string; /** Today only: a workout can still be started. */ onAdd?: (() => void) | undefined }) {
  const { text, space, colors } = useTheme();
  return (
    <Card variant="hero" testID="added-unread" style={{ padding: space[4.5], gap: space[2] }}>
      <Overline color={colors.copperText}>{heading}</Overline>
      <Text style={[text('body'), styles.muted]}>{WORKOUTS_UNREAD}</Text>
      {onAdd ? <AddPill label="Add a workout" testID="today-log-anyway" onPress={onAdd} style={{ marginTop: space[2], alignSelf: 'flex-start' }} /> : null}
    </Card>
  );
}

/** On its day: as a planned workout's card (Start workout, Preview), with Remove where Swap sits. */
export function AddedDayCard({ added, view, heading, removing, onView, onRemove, photo: photoIn, starting, onStart }: Actions & { photo: WorkoutPhoto | null; starting: boolean; onStart: () => void }) {
  const { text, space, lift } = useTheme();
  const photo = useCardPhoto(photoIn);
  const p = photo !== null;
  const meta = view.counts.exercises === null ? view.line : planMeta({ exercises: view.counts.exercises, sets: view.counts.sets ?? { min: 0, max: 0 } }, view.counts.sets !== null);
  return (
    <View testID={`added-card-${added.id}`} style={[styles.dayCard, p && styles.photoCard, { padding: space[4], gap: space[2.5] }, lift('elevated'), p && styles.photoEdge]}>
      {photo ? <CardPhoto photo={photo} testID={`added-photo-${added.id}`} /> : null}
      <Text style={[text('caption'), styles.overline, p && styles.onPhotoMuted]}>{heading}</Text>
      <Text style={[text('screenTitle'), p && styles.onPhotoInk]} maxFontSizeMultiplier={TITLE_MAX_SCALE}>
        {keepTailTogether(view.name)}
      </Text>
      <View style={[styles.row, styles.wrap, { gap: space[2] }]}>
        {meta !== null ? <Text style={[text('body'), styles.muted, styles.grow, p && styles.onPhotoMuted]}>{meta}</Text> : null}
        <View style={styles.right}>
          <WhitePill trash onPhoto={p} label="Remove" spoken={`Remove ${view.name}`} testID={`added-remove-${added.id}`} onPress={onRemove} disabled={removing || starting} />
        </View>
      </View>
      <View style={[buttonPair.row, { gap: space[2.5], marginTop: space[1] }]}>
        <View style={buttonPair.main}>
          <Button onPhoto={p} title="Start workout" testID={`added-start-${added.id}`} ph-label="log_start_workout" onPress={onStart} busy={starting} disabled={removing} />
        </View>
        {view.canView ? (
          <View style={buttonPair.second}>
            <Button onPhoto={p} variant="secondary" title="Preview" testID={`added-view-${added.id}`} onPress={onView} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexWrap: 'wrap' },
  grow: { flexGrow: 1, flexShrink: 0, flexBasis: 'auto', maxWidth: '100%' },
  right: { marginLeft: 'auto', flexShrink: 0 },
  muted: { color: palette.text2 },
  pressed: { opacity: pressedOpacity },
  overline: { fontFamily: fontFamilyFor('sans', 800), textTransform: 'uppercase', letterSpacing: 1.1, color: palette.text2 },
  dayCard: { borderRadius: radius.card, backgroundColor: elevatedFill },
  photoCard: { overflow: 'hidden', backgroundColor: onPhoto.shade },
  photoEdge: { borderWidth: 1, borderColor: onPhoto.cardEdge },
  onPhotoInk: { color: onPhoto.text, ...photoTextShadow },
  onPhotoMuted: { color: onPhoto.text2, ...photoTextShadow },
  pill: { minHeight: tapTarget.min, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', borderRadius: radius.pill, justifyContent: 'center', borderWidth: 1.5, borderColor: palette.line, backgroundColor: elevatedFill },
  pillWord: { flexShrink: 1 },
  whitePill: { backgroundColor: pillFill },
  photoPill: { backgroundColor: onPhoto.pillFill, borderWidth: 1, borderColor: onPhoto.pillEdge },
});
