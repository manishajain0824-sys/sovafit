import { useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { exerciseDemoUrl } from '@/lib/demo-link';
import { coachPairOk } from '@/lib/coach-photo-layers';
import { exerciseImageUrl } from '@/lib/exercise-detail-api';
import { coachFullSource } from '@/components/log/coach-photo';
import { openDemo } from '@/lib/open-demo';
import { Button } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { contentMaxWidth, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { chipStyle } from '@/components/ui/painter-style';
import { ExerciseGallery } from './exercise-gallery';

/** "quadriceps" -> "Quadriceps" (the data stores muscles in lower case). */
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * What an exercise is: start and end photos (a swipeable gallery), a "Watch demo" button under them (the saved YouTube video, or a YouTube
 * search for the exercise when there is none, opened in the app), muscles, equipment and numbered steps. Same page-sheet pattern as the note sheet. `detail` is undefined while it loads or when
 * it was never loaded and the phone is offline.
 */
export function ExerciseInfoSheet({
  name: openName,
  detail: openDetail,
  onClose,
  sans = false,
}: {
  /** Null hides the sheet. */
  name: string | null;
  detail: ExerciseDetail | undefined;
  onClose: () => void;
  /** Logger v2: the title in the sans heading style of its other sheets (History), not the serif screen title. */
  sans?: boolean;
}) {
  const { text, logText, space, radius, sheetTitle, scheme } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  // Closing clears the exercise at once, but the sheet still slides away for a moment: it keeps showing what it had, or
  // "Details aren't available" flashed there on every close.
  const [held, setHeld] = useState({ name: openName, detail: openDetail });
  if (openName !== null && (held.name !== openName || held.detail !== openDetail)) setHeld({ name: openName, detail: openDetail });
  const { name, detail } = openName !== null ? { name: openName, detail: openDetail } : held;
  const muscles = detail ? [...detail.primaryMuscles, ...detail.secondaryMuscles] : [];
  // Re-checked here as well as when it was loaded: a real YouTube video link, else a YouTube search for the exercise.
  const videoUrl = exerciseDemoUrl(detail?.videoUrl, name);
  // The coach's own pictures replace the library's for this exercise (start, then end). Each slot shows the library's
  // picture until the coach's has loaded, and keeps it if the coach's can't load.
  // The pair is shown together: if either of the coach's links failed, both fall back to the library's.
  const [failedLinks, setFailedLinks] = useState<readonly string[]>([]);
  const coach = (detail?.coachPictures ?? []).slice(0, 2).map(coachFullSource);
  const coachOk = coachPairOk(coach.map((c) => c?.uri), failedLinks);
  const library = detail ? detail.imagePaths.slice(0, 2).map((p) => exerciseImageUrl(p)) : [];
  const photos = (coachOk ? coach : library).map((_, i) => ({ library: library[i], coach: coachOk ? coach[i] : undefined }));

  return (
    <Modal visible={openName !== null} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      <SafeAreaView style={styles.fill} edges={['top', 'bottom']}>
        <ScrollView
          testID="exercise-sheet"
          contentContainerStyle={[styles.column, { padding: space[4], gap: space[4] }]}
        >
          {/* Close sits at the top so it is always on screen, however long the instructions are. */}
          <View style={[styles.titleRow, { gap: space[2] }]}>
            <Text style={[sans ? logText('sectionHeading') : text('screenTitle'), !sans && sheetTitle(), styles.flex]} accessibilityRole="header" testID="exercise-sheet-name">
              {name ?? ''}
            </Text>
            <CloseButton testID="exercise-sheet-close" onPress={onClose} />
          </View>

          {photos.length > 0 ? (
            <ExerciseGallery
              // A different exercise starts again on its start picture; the coach's pictures arriving later do not.
              key={`${photos.length}|${photos.map((p) => p.library ?? p.coach?.cacheKey ?? '').join('|')}`}
              photos={photos}
              onCoachError={(uri) => setFailedLinks((f) => [...f, uri])}
              name={name}
              estimatedWidth={Math.min(windowWidth, contentMaxWidth) - 2 * space[4]}
            />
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
                    chipStyle(i < (detail?.primaryMuscles.length ?? 0), scheme).box,
                    {
                      borderRadius: radius.pill,
                      paddingHorizontal: space[3],
                      paddingVertical: space[1],
                    },
                  ]}
                >
                  {/* Painter G1: kit chips (primary muscles selected); text token, AA on both fills. */}
                  <Text style={[text('caption'), { color: chipStyle(false, scheme).text.color }]}>{title(m)}</Text>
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

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: sheetFill },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start' },
  tags: { flexDirection: 'row', flexWrap: 'wrap' },
  step: { flexDirection: 'row' },
  flex: { flex: 1 },
});
