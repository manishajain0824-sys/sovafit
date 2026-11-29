// "Swap today's workout" (approved swap mockup, 2026-11-29): Build my own (a blank workout, named first, in the same
// sheet: no sheet opens another) or Do a past workout (the client's finished workouts, newest first, a repeat shown
// once with "Last done …"). The planned workout stays on today as "Swapped". Without a planned workout (a rest day's
// "Log a workout anyway", Workouts' "+ Log a workout not on the plan") it is "Log a workout": the same two choices,
// logged as an extra workout with nothing swapped.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { tapTarget } from '@caltracker/design-tokens';
import { lastDoneLabel, pastWorkoutChoices, type PastWorkout } from '@caltracker/shared';
import { Button, ErrorText } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/icons';
import { BackButton, SheetHeader } from '@/components/ui/nav-buttons';
import { PlusIcon } from '@/components/today/icons';
import { closeAsking } from '@/lib/use-discard-guard';
import { fetchPastWorkouts } from '@/lib/workout-swap-api';
import { swapSheetCopy } from '@/lib/workout-swap-logic';
import { contentMaxWidth, palette, pressedOpacity } from '@/theme/theme';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';
import { DEFAULT_UNPLANNED_NAME, NameForm, nameDirty } from './name-sheet';

const PAST_FAILED = 'Couldn’t load your past workouts. Check your connection and try again.';

type Past = { state: 'loading' } | { state: 'error' } | { state: 'ready'; rows: PastWorkout[] };

export function SwapSheet({
  visible,
  plannedName,
  starting,
  onBuild,
  onPast,
  onClose,
}: {
  visible: boolean;
  /** Today's planned workout being swapped, or null when nothing is planned (Log a workout: no swap). */
  plannedName: string | null;
  /** 'unplanned' while a built workout starts, `past:<logId>` while a past one does (useStartWorkout's starting). */
  starting: string | null;
  onBuild: (name: string) => void;
  onPast: (logId: string) => void;
  onClose: () => void;
}) {
  const { text, space, radius, colors } = useTheme();
  const [step, setStep] = useState<'choose' | 'name'>('choose');
  const [draft, setDraft] = useState(DEFAULT_UNPLANNED_NAME);
  const [past, setPast] = useState<Past>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!visible) return;
    setStep('choose');
    setDraft(DEFAULT_UNPLANNED_NAME);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setPast({ state: 'loading' });
    void fetchPastWorkouts().then(
      (rows) => alive && setPast({ state: 'ready', rows: pastWorkoutChoices(rows) }),
      () => alive && setPast({ state: 'error' }),
    );
    return () => {
      alive = false;
    };
  }, [visible, attempt]);

  const dirty = step === 'name' && nameDirty(draft);
  const close = () => closeAsking(dirty, onClose);
  const now = new Date().toISOString();
  const copy = swapSheetCopy(plannedName);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal={!dirty} onRequestClose={close}>
      <SafeAreaView style={styles.fill} edges={['top', 'bottom']}>
        {step === 'name' ? (
          <View style={[styles.column, { padding: space[4], gap: space[4] }]}>
            <View style={[styles.row, { gap: space[2] }]}>
              <BackButton testID="swap-back" accessibilityLabel={plannedName === null ? 'Back to choices' : 'Back to swap choices'} onPress={() => setStep('choose')} />
              <View style={styles.flex}>
                <SheetHeader title="Build my own" closeTestID="swap-close" onClose={close} />
              </View>
            </View>
            <NameForm draft={draft} onChange={setDraft} busy={starting === 'unplanned'} onStart={onBuild} />
          </View>
        ) : (
          <ScrollView contentContainerStyle={[styles.column, { padding: space[4], gap: space[3] }]} testID="swap-sheet">
            <SheetHeader title={copy.title} closeTestID="swap-close" onClose={close} />
            <Text style={[text('body'), styles.muted]}>{copy.intro}</Text>
            <Pressable
              testID="swap-build-own"
              onPress={() => setStep('name')}
              accessibilityRole="button"
              accessibilityLabel="Build my own"
              accessibilityHint="Add exercises as you go"
              style={({ pressed }) => [styles.option, styles.row, { borderRadius: radius.button, padding: space[3], gap: space[3] }, pressed && styles.pressed]}
            >
              <View style={[styles.optionIcon, { borderRadius: radius.input }]}>
                <PlusIcon color={colors.copperText} />
              </View>
              <View style={styles.flex}>
                <Text style={text('sectionHeading')}>Build my own</Text>
                <Text style={[text('caption'), styles.muted]}>Add exercises as you go</Text>
              </View>
              <ChevronIcon size={18} />
            </Pressable>

            <Text style={[text('caption'), styles.overline, { marginTop: space[2] }]} accessibilityRole="header">
              Do a past workout
            </Text>
            {past.state === 'loading' ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading past workouts" /> : null}
            {past.state === 'error' ? (
              <View style={{ gap: space[2] }}>
                <ErrorText code="swap_past_load_failed">{PAST_FAILED}</ErrorText>
                <Button variant="secondary" title="Try again" onPress={() => setAttempt((a) => a + 1)} />
              </View>
            ) : null}
            {past.state === 'ready' && past.rows.length === 0 ? (
              <Text testID="swap-past-empty" style={[text('body'), styles.muted]}>
                No finished workouts yet. Build your own instead.
              </Text>
            ) : null}
            {past.state === 'ready'
              ? past.rows.map((p) => {
                  const when = lastDoneLabel(p.finishedAt, now);
                  const busy = starting === `past:${p.logId}`;
                  return (
                    <Pressable
                      key={p.logId}
                      testID={`swap-past-${p.logId}`}
                      onPress={() => onPast(p.logId)}
                      disabled={starting !== null}
                      accessibilityRole="button"
                      accessibilityLabel={`${p.name}, ${when}`}
                      accessibilityHint="Starts this workout with your own weights"
                      accessibilityState={{ busy, disabled: starting !== null }}
                      style={({ pressed }) => [
                        styles.past,
                        styles.row,
                        { borderRadius: radius.input, paddingHorizontal: space[3], paddingVertical: space[2.5], gap: space[2] },
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={[text('body'), styles.bold, styles.flex]} numberOfLines={2}>
                        {p.name}
                      </Text>
                      {busy ? <ActivityIndicator color={palette.ink} /> : <Text style={[text('caption'), styles.muted]}>{when}</Text>}
                    </Pressable>
                  );
                })
              : null}
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  muted: { color: palette.text2 },
  bold: { fontFamily: fontFamilyFor('sans', 700) },
  pressed: { opacity: pressedOpacity },
  overline: { fontFamily: fontFamilyFor('sans', 800), textTransform: 'uppercase', letterSpacing: 1.1, color: palette.text2 },
  option: { minHeight: 64, backgroundColor: palette.card },
  optionIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.fill },
  past: { minHeight: tapTarget.min + 8, backgroundColor: palette.card },
});
