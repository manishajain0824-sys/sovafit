import { useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { shownPictures, type ExerciseDetail } from '@/lib/exercise-detail';
import { useCoachPictureUrls } from '@/lib/use-exercise-details';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { coachFirst, fromLine } from '@/lib/tasks-logic';
import { exerciseDemoUrl } from '@/lib/demo-link';
import { exerciseImageUrl } from '@/lib/exercise-detail-api';
import { openDemo } from '@/lib/open-demo';
import { Button } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { contentMaxWidth, exercisePhotoHeight, palette, photoLabelFill, pressedOpacity, segmentOnFill, segmentOnText, photoLabelText } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** "quadriceps" -> "Quadriceps" (the data stores muscles in lower case). */
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * What an exercise is: start and end photos, a "Watch demo" button under them (the saved YouTube video, or a YouTube
 * search for the exercise when there is none, opened in the app), muscles, equipment and numbered steps. Same page-sheet pattern as the note sheet. `detail` is undefined while it loads or when
 * it was never loaded and the phone is offline.
 */
export function ExerciseInfoSheet({
  name,
  detail,
  onClose,
}: {
  /** Null hides the sheet. */
  name: string | null;
  detail: ExerciseDetail | undefined;
  onClose: () => void;
}) {
  const { text, space, radius } = useTheme();
  const muscles = detail ? [...detail.primaryMuscles, ...detail.secondaryMuscles] : [];
  // Re-checked here as well as when it was loaded: a real YouTube video link, else a YouTube search for the exercise.
  const videoUrl = exerciseDemoUrl(detail?.videoUrl, name);
  // The coach's own pictures (board EX2) replace ours when they have some and the links load.
  const shown = shownPictures(detail, useCoachPictureUrls([detail]));

  return (
    <Modal visible={name !== null} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      <SafeAreaView style={styles.fill} edges={['top', 'bottom']}>
        <ScrollView
          testID="exercise-sheet"
          contentContainerStyle={[styles.column, { padding: space[4], gap: space[4] }]}
        >
          {/* Close sits at the top so it is always on screen, however long the instructions are. */}
          <View style={[styles.titleRow, { gap: space[2] }]}>
            <Text style={[text('screenTitle'), styles.flex]} accessibilityRole="header" testID="exercise-sheet-name">
              {name ?? ''}
            </Text>
            <CloseButton testID="exercise-sheet-close" onPress={onClose} />
          </View>

          {shown.kind === 'coach' ? <CoachPictures name={name ?? 'Exercise'} pictures={shown.pictures} /> : null}

          {shown.kind === 'default' && shown.paths.length > 0 ? (
            <View style={{ gap: space[2] }}>
              {shown.paths.slice(0, 2).map((p, i, all) => (
                <Image
                  key={p}
                  source={{ uri: exerciseImageUrl(p) }}
                  resizeMode="cover"
                  accessibilityLabel={`${name ?? 'Exercise'} ${all.length === 1 ? 'photo' : i === 0 ? 'start position' : 'end position'}`}
                  style={[styles.photo, { borderRadius: radius.card }]}
                />
              ))}
            </View>
          ) : null}

          {/* Under the photos: opens in the app (Safari's sheet), so Done comes straight back here. */}
          {videoUrl ? (
            <Button
              testID="exercise-sheet-demo"
              variant="secondary"
              title="Watch demo"
              onPress={() => openDemo(videoUrl)}
            />
          ) : null}

          {!detail ? <Text style={text('body')}>Details aren’t available right now.</Text> : null}

          {muscles.length > 0 ? (
            <View style={[styles.tags, { gap: space[2] }]}>
              {muscles.map((m, i) => (
                <View
                  key={`${m}-${i}`}
                  style={[
                    styles.tag,
                    {
                      borderRadius: radius.pill,
                      paddingHorizontal: space[3],
                      paddingVertical: space[1],
                    },
                    i < (detail?.primaryMuscles.length ?? 0) ? styles.tagPrimary : styles.tagSecondary,
                  ]}
                >
                  {/* Ink, not the muted caption grey: readable on the grey chip (b11 review). */}
                  <Text style={[text('caption'), { color: palette.ink }]}>{title(m)}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {detail?.equipment ? <Text style={text('body')}>{`Equipment: ${title(detail.equipment)}`}</Text> : null}

          {detail && detail.instructions.length > 0 ? (
            <View style={{ gap: space[2] }}>
              <Text style={text('sectionHeading')} accessibilityRole="header">
                Instructions
              </Text>
              {detail.instructions.map((step, i) => (
                <View key={i} style={[styles.step, { gap: space[2] }]}>
                  <Text style={[text('body'), { minWidth: space[6] }]}>{`${i + 1}.`}</Text>
                  <Text style={[text('body'), styles.flex]}>{step}</Text>
                </View>
              ))}
            </View>
          ) : null}

        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

/**
 * The coach's own pictures (board EX2): one big picture with a small "From <coach>" label, and a Start / End switch
 * (44 pt) when they gave both. One picture: no switch.
 */
function CoachPictures({ name, pictures }: { name: string; pictures: { url: string; thumbUrl: string }[] }) {
  const { text, space, radius } = useTheme();
  const coach = coachFirst(useCoachProfile()?.name);
  const [index, setIndex] = useState(0);
  const at = Math.min(index, pictures.length - 1);
  const picture = pictures[at];
  if (!picture) return null;
  const labels = ['Start', 'End'] as const;
  return (
    <View testID="exercise-sheet-coach-pictures" style={[styles.photo, styles.coachPhoto, { borderRadius: radius.card }]}>
      <Image
        source={{ uri: picture.url }}
        resizeMode="cover"
        accessibilityLabel={`${name} ${pictures.length === 1 ? 'photo' : at === 0 ? 'start position' : 'end position'}, from ${coach ?? 'your coach'}`}
        style={StyleSheet.absoluteFill}
      />
      <View style={[styles.overlayRow, { padding: space[2], gap: space[2] }]} pointerEvents="box-none">
        <View testID="exercise-sheet-from-coach" style={[styles.fromChip, { borderRadius: radius.pill, paddingHorizontal: space[2.5], paddingVertical: space[1] }]}>
          <Text style={[text('sectionHeading'), styles.small, styles.onPhoto]}>{fromLine(coach)}</Text>
        </View>
        {pictures.length > 1 ? (
          <View accessibilityRole="tablist" accessibilityLabel="Picture" style={[styles.switchTrack, { borderRadius: radius.pill, padding: space[1] / 2 }]}>
            {labels.map((label, i) => {
              const on = i === at;
              return (
                <Pressable
                  key={label}
                  testID={`exercise-sheet-picture-${label.toLowerCase()}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  onPress={() => setIndex(i)}
                  style={({ pressed }) => [styles.switchSegment, { borderRadius: radius.pill, paddingHorizontal: space[3] }, on && styles.switchOn, pressed && { opacity: pressedOpacity }]}
                >
                  <Text style={[text('sectionHeading'), styles.small, on ? styles.switchOnText : styles.onPhoto]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  coachPhoto: { overflow: 'hidden', justifyContent: 'flex-end' },
  overlayRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  fromChip: { backgroundColor: photoLabelFill },
  onPhoto: { color: photoLabelText },
  switchTrack: { flexDirection: 'row', backgroundColor: photoLabelFill },
  switchSegment: { minHeight: 44, minWidth: 56, alignItems: 'center', justifyContent: 'center' },
  switchOn: { backgroundColor: segmentOnFill },
  small: { fontSize: 13 },
  switchOnText: { color: segmentOnText },
  fill: { flex: 1, backgroundColor: palette.bg },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start' },
  photo: {
    width: '100%',
    height: exercisePhotoHeight,
    backgroundColor: palette.surface,
  },
  tags: { flexDirection: 'row', flexWrap: 'wrap' },
  tag: {},
  tagPrimary: { backgroundColor: palette.warningBg },
  tagSecondary: { backgroundColor: palette.surface },
  step: { flexDirection: 'row' },
  flex: { flex: 1 },
});
