import { useCameraPermissions, type CameraView } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { readLabel, type LabelPass, type LabelReading } from '@caltracker/shared';
import { shadow } from '@caltracker/design-tokens';
import { font, foodText } from '@/components/food/food-type';
import { FoodSkeleton } from '@/components/food/food-ui';
import { ColumnOption, LABEL_CAMERA_MAX_SCALE, LabelViewfinder, PhotoButton } from '@/components/food/label-ui';
import { Button, Card, TextButton } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { cleanBarcode } from '@/lib/barcode-scan';
import { deviceRegion } from '@/lib/device-region';
import { setLabelDraft } from '@/lib/label-draft-store';
import { columnLine, columnNote, columnQuestion, draftFrom, labelOutcome, mergeDrafts, missingLine, unclearLine, type LabelDraft, type LabelOutcome } from '@/lib/label-flow';
import { readLabelPhoto } from '@/lib/label-photo';
import { useLabelPhoto } from '@/lib/label-photo-flag';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

type Problem = Exclude<LabelOutcome, { kind: 'form' } | { kind: 'column' }>;
type Phase =
  | { kind: 'camera' }
  | { kind: 'reading' }
  | { kind: 'problem'; problem: Problem; draft: LabelDraft | null }
  | { kind: 'column'; left: LabelReading; right: LabelReading; pick: 0 | 1 | 'neither' | null };

/**
 * Photograph the label: after a barcode scan found nothing, or from Create a food (`?from=form`, pushed over the form, which
 * takes the numbers when this closes), the person photographs the pack's nutrition table and the
 * numbers are read on the phone (Apple Vision; nothing is uploaded, and the camera's temporary copy is deleted right
 * after it is read). What was read opens Create a food, filled in and marked where the reading was unsure; nothing is
 * saved until the person taps Save food there. Problems offer "Take again", the numbers that were read, or typing.
 * `?barcode=` and `?day=` are kept for the form.
 */
export default function LabelPhotoScreen() {
  const { scheme } = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ barcode?: string; day?: string; from?: string }>();
  // Opened over Create a food: close back onto it, so what was typed there stays.
  const fromForm = params.from === 'form';
  const labelPhoto = useLabelPhoto();
  const [permission] = useCameraPermissions();
  const [phase, setPhase] = useState<Phase>({ kind: 'camera' });
  const [torch, setTorch] = useState(false);
  const camera = useRef<CameraView>(null);
  const busy = useRef(false);
  const alive = useRef(true);
  // The first photo's numbers while "Add another photo" is open: the second photo only fills its blanks.
  const kept = useRef<LabelDraft | null>(null);
  // The photo's text, only while "Which column?" is open (the answer reads it again). Never stored or logged.
  const passes = useRef<LabelPass[] | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      passes.current = null;
    };
  }, []);

  const barcode = cleanBarcode(params.barcode);
  // As the scanner's own "Create a food": the barcode goes with the form (saved with the food, not shown).
  const formParams = { ...(barcode ? { barcode } : {}), ...(params.day ? { day: params.day } : {}) };
  // The camera was allowed on the scanner or Create a food, the ways here. If it no longer is, go back to them.
  // Label photo off for this account (label-photo-flag.ts), e.g. opened by a link: back to the scanner too.
  const allowed = !!permission?.granted && labelPhoto;
  const back = permission !== null && !allowed;
  useEffect(() => {
    if (!back) return;
    if (fromForm) router.back();
    else router.replace({ pathname: '/food/scan', params: params.day ? { day: params.day } : {} });
  }, [back, router, params.day, fromForm]);

  const openForm = (draft: LabelDraft) => {
    setLabelDraft(draft);
    if (fromForm) router.back();
    else router.replace({ pathname: '/food/custom', params: { ...formParams, label: '1' } });
  };
  // "Type it in" / "Neither one": an empty form, or the first photo's numbers when "Add another photo" came before.
  const typeItIn = () => {
    if (kept.current) openForm(kept.current);
    else if (fromForm) router.back();
    else router.replace({ pathname: '/food/custom', params: formParams });
  };
  const merged = (r: LabelReading): LabelDraft => (kept.current ? mergeDrafts(kept.current, draftFrom(r)) : draftFrom(r));

  /** Where one reading leads: the form, or the card that says what is wrong with it. */
  const settle = (draft: LabelDraft) => {
    const outcome = labelOutcome(draft);
    if (outcome.kind === 'form') openForm(draft);
    else if (outcome.kind !== 'column') setPhase({ kind: 'problem', problem: outcome, draft: outcome.kind === 'unreadable' ? null : draft });
  };

  const shoot = async () => {
    if (busy.current || !camera.current) return;
    busy.current = true;
    setPhase({ kind: 'reading' });
    try {
      // The flash stays on for the photo itself and goes off right after, also when no photo came back.
      const photo = await camera.current.takePictureAsync({ quality: 1, shutterSound: false }).finally(() => {
        if (alive.current) setTorch(false);
      });
      const read = await readLabelPhoto(photo.uri, deviceRegion());
      if (!alive.current) return;
      const first = draftFrom(readLabel(read));
      if (first.guessed) {
        passes.current = read;
        setPhase({ kind: 'column', left: readLabel(read, { column: 0 }), right: readLabel(read, { column: 1 }), pick: null });
      } else settle(kept.current ? mergeDrafts(kept.current, first) : first);
    } catch {
      // No photo, or it could not be read: the same card as a label with no numbers on it.
      if (alive.current) setPhase({ kind: 'problem', problem: { kind: 'unreadable' }, draft: null });
    } finally {
      busy.current = false;
    }
  };

  const again = () => {
    passes.current = null;
    setPhase({ kind: 'camera' });
  };
  const another = (draft: LabelDraft) => {
    kept.current = draft;
    again();
  };
  const pickColumn = (p: Extract<Phase, { kind: 'column' }>) => {
    if (p.pick === null) return;
    passes.current = null;
    if (p.pick === 'neither') typeItIn();
    else settle(merged(p.pick === 0 ? p.left : p.right));
  };

  const takeAgain = <Button title="Take again" testID="label-again" onPress={again} />;
  // The result cards keep the person's full text size, so they scroll. The camera never scrolls: its text is capped
  // (LABEL_CAMERA_MAX_SCALE), so the frame and the photo button always fit, also on a small phone.
  const scrolls = allowed && (phase.kind === 'problem' || phase.kind === 'column');
  let body;
  if (!allowed) {
    body = <FoodSkeleton rows={3} />;
  } else if (phase.kind === 'problem') {
    const { problem, draft } = phase;
    const useIt = draft ? <Button title="Use what we read" variant="secondary" testID="label-use" onPress={() => openForm(draft)} /> : null;
    body =
      problem.kind === 'unreadable' ? (
        <Card variant="hero" style={styles.panel} testID="label-unreadable">
          <Text style={font(800, 18)} accessibilityRole="header">
            We couldn&apos;t read this label
          </Text>
          <Text style={[font(500, 15), foodText.muted]}>Try again in good light, with the whole table in the frame. You can also type the numbers in.</Text>
          {takeAgain}
          <Button title="Type it in" variant="secondary" testID="label-type" onPress={typeItIn} />
        </Card>
      ) : problem.kind === 'unclear' ? (
        <Card variant="hero" style={styles.panel} testID="label-unclear">
          <Text style={font(800, 18)} accessibilityRole="header">
            Some numbers weren&apos;t clear
          </Text>
          <Text style={[font(500, 15), foodText.muted]}>{unclearLine(problem.names)}</Text>
          {takeAgain}
          {useIt}
        </Card>
      ) : (
        <Card variant="hero" style={styles.panel} testID="label-missing">
          <Text style={font(800, 18)} accessibilityRole="header">
            Part of the label is missing
          </Text>
          <Text style={[font(500, 15), foodText.muted]}>{missingLine(problem.names)}</Text>
          {draft ? <Button title="Add another photo" testID="label-another" onPress={() => another(draft)} /> : null}
          {useIt}
          <TextButton title="Take again" testID="label-again" onPress={again} />
        </Card>
      );
  } else if (phase.kind === 'column') {
    const pick = (v: 0 | 1 | 'neither') => setPhase({ ...phase, pick: v });
    body = (
      <Card variant="hero" style={styles.panel} testID="label-column">
        <Text style={font(800, 18)} accessibilityRole="header">
          {columnQuestion(phase.left.unit)}
        </Text>
        <Text style={[font(500, 15), foodText.muted]}>{columnNote(phase.left.columns)}</Text>
        <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel={columnQuestion(phase.left.unit)}>
          <ColumnOption title="Left column" line={columnLine(phase.left)} selected={phase.pick === 0} onPress={() => pick(0)} scheme={scheme} testID="label-column-left" />
          <ColumnOption title="Right column" line={columnLine(phase.right)} selected={phase.pick === 1} onPress={() => pick(1)} scheme={scheme} testID="label-column-right" />
          <ColumnOption title="Neither one" selected={phase.pick === 'neither'} onPress={() => pick('neither')} scheme={scheme} testID="label-column-neither" />
        </View>
        <Button title="Use this column" testID="label-column-use" disabled={phase.pick === null} onPress={() => pickColumn(phase)} />
        <TextButton title="Take again" testID="label-again" onPress={again} />
      </Card>
    );
  } else {
    const reading = phase.kind === 'reading';
    body = (
      <>
        <LabelViewfinder camera={camera} torch={torch} reading={reading} />
        <Text style={[font(500, 15), foodText.muted, styles.hint]} maxFontSizeMultiplier={LABEL_CAMERA_MAX_SCALE}>{'Fit the whole table in the frame.\nKeep the pack flat and avoid glare.'}</Text>
        <View style={styles.row}>
          <View style={[styles.side, styles.start]}>
            <Pressable
              onPress={() => setTorch((t) => !t)}
              accessibilityRole="switch"
              accessibilityLabel="Flash"
              accessibilityState={{ checked: torch }}
              testID="label-flash"
              style={({ pressed }) => [styles.flash, torch && styles.flashOn, { boxShadow: shadow.sm[scheme] }, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[font(700, 15), torch && { color: palette.onPrimary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={LABEL_CAMERA_MAX_SCALE}>
                Flash {torch ? 'on' : 'off'}
              </Text>
            </Pressable>
          </View>
          <PhotoButton onPress={() => void shoot()} busy={reading} />
          <View style={styles.side} />
        </View>
      </>
    );
  }

  return (
    <SafeAreaView style={styles.fill} edges={['left', 'right', 'bottom']}>
      <View style={[styles.fill, styles.column]}>
        <View style={styles.head}>
          <Text style={[foodText.title, styles.flex]} accessibilityRole="header" maxFontSizeMultiplier={LABEL_CAMERA_MAX_SCALE}>
            Photograph the label
          </Text>
          <CloseButton testID="label-close" onPress={() => router.back()} />
        </View>
        {scrolls ? (
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollBody} alwaysBounceVertical={false} testID="label-cards">
            {body}
          </ScrollView>
        ) : (
          body
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  flex: { flex: 1 },
  column: { padding: 16, gap: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // Out to the screen's edges (the column's padding moves into the scroll body), so a card's shadow is never cut.
  scroll: { flex: 1, margin: -16 },
  scrollBody: { padding: 16 },
  panel: { gap: 12 },
  options: { gap: 10 },
  hint: { textAlign: 'center' },
  // The photo button sits in the middle: the flash pill and an empty box of the same share on either side of it.
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  side: { flex: 1 },
  start: { alignItems: 'flex-start' },
  flash: { minHeight: 44, maxWidth: '100%', paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: palette.divider, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center' },
  flashOn: { backgroundColor: palette.primary, borderColor: palette.primary },
});
