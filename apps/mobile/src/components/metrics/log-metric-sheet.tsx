import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, Keyboard, Modal, Platform, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { borderWidth, buttonMinHeight, tapTarget } from '@caltracker/design-tokens';
import {
  METRIC_CATALOGUE,
  formatShortDate,
  isMetricKey,
  localToday,
  metricInputValue,
  metricUnit,
  parseMetricInput,
  type AnyMetricDefinition,
  type IsoDate,
  type MetricEntry,
  type MetricTileKey,
  type Units,
} from '@caltracker/shared';
import { Button, ErrorText, TextButton } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/icons';
import { deleteMyWeight, saveMyWeight } from '@/lib/body-api';
import type { ShownError } from '@/lib/error-shown';
import { deleteMyMetric, saveMyMetric } from '@/lib/metrics-api';
import { clientCanDelete, clientEditKind, lastValueLine, type logChoices } from '@/lib/metrics-view';
import { stepWeightDate } from '@/lib/progress';
import { contentMaxWidth, palette, pressedOpacity } from '@/theme/theme';
import { CloseButton } from '@/components/ui/nav-buttons';
import { closeAsking } from '@/lib/use-discard-guard';
import { chipScrollTarget } from '@/lib/chip-scroll-logic';
import { useTheme } from '@/theme/use-theme';
import { Divider } from '@/components/ui/divider';

/** One metric the sheet can log (logChoices: the six built-in ones, then the custom tiles shown). */
export type LogChoice = ReturnType<typeof logChoices>[number];

/** "weight", "hips", but "VO2 max": the metric's name inside a sentence or a button. */
const wordFor = (def: AnyMetricDefinition) => def.label.toLowerCase().replace('vo2', 'VO2');

/**
 * "Log a metric" (approved log sheet, client version without the InBody scan link): pick the metric (custom tiles
 * too), type the value in the client's own unit, step the date (never past today), Save. Opened with an entry, it
 * changes or deletes that entry instead (the client's own typed values only: new Metrics entries, or weigh-ins from
 * before Metrics).
 */
export function LogMetricSheet({
  visible,
  workspaceId,
  units,
  entries,
  choices,
  coachFirstName,
  initialKey,
  editing,
  onClose,
  onSaved,
}: {
  visible: boolean;
  workspaceId: string | null;
  units: Units | null;
  entries: readonly MetricEntry<MetricTileKey>[];
  choices: readonly LogChoice[];
  coachFirstName: string | null;
  initialKey: MetricTileKey;
  editing: MetricEntry<MetricTileKey> | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { text, space, radius, device } = useTheme();
  const today = localToday();
  const [key, setKey] = useState<MetricTileKey>(initialKey);
  const [value, setValue] = useState('');
  const [date, setDate] = useState<IsoDate>(today);
  const [error, setError] = useState<ShownError | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const keyboardPad = useKeyboardPad(visible);
  // With the keyboard up the sheet is short, and its content doesn't scroll inside the page sheet: the "What" chips
  // become one row that scrolls sideways, so the value and the date stay fully above the pinned Save (b11 review: the
  // date row was cut in half) and every metric can still be picked.
  const typing = keyboardPad > 0;
  const chipRow = useSelectedChipInView(typing, key);

  // The choices change with every reload (an Apple Health sync while the sheet is open): read, not a reason to reset.
  const choicesRef = useRef(choices);
  choicesRef.current = choices;

  useEffect(() => {
    if (!visible) return;
    setKey(editing?.metricKey ?? initialKey);
    const start = editing ? defFor(choicesRef.current, editing.metricKey) : null;
    setValue(editing && start && units ? String(metricInputValue(start, editing.value, units)) : '');
    setDate(editing?.measuredOn ?? localToday());
    setError(null);
  }, [visible, editing, initialKey, units]);

  // A metric removed meanwhile (on another device) is no longer known: nothing to save it as.
  const known = defFor(choices, key);
  const def = known ?? METRIC_CATALOGUE.weight_kg;
  const unit = units ? metricUnit(def, units) : '';
  const last = units && !editing ? lastValueLine(entries, def, units, today, coachFirstName) : null;
  const kind = editing ? clientEditKind(editing) : null;
  // Typed (or changed) value: × asks "Discard changes?", and swipe-down is held back.
  const startValue = editing && units ? String(metricInputValue(def, editing.value, units)) : '';
  const dirty = !saving && value.trim() !== startValue.trim();
  const close = () => closeAsking(dirty, onClose);
  const dateText = date === today ? `Today, ${formatShortDate(date, today)}` : formatShortDate(date, today);

  async function save() {
    if (savingRef.current || !units || !workspaceId || !known) return;
    const parsed = parseMetricInput(def, value, units);
    if (!parsed.ok) {
      setError({ code: 'metric_invalid', text: parsed.error });
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      if (editing && kind === 'weighin') {
        await saveMyWeight({ workspaceId, measuredOn: date, weightKg: parsed.value, id: editing.id });
      } else {
        await saveMyMetric({ workspaceId, metricKey: key, measuredOn: date, value: parsed.value, id: editing?.id });
      }
      onSaved();
      onClose();
    } catch {
      setError({ code: 'metric_save_failed', text: 'Could not save that. Check your connection and try again.' });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function confirmDelete() {
    if (!editing) return;
    const when = formatShortDate(editing.measuredOn, today);
    Alert.alert(`Delete the entry from ${when}?`, 'This removes it from your Metrics.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete entry',
        style: 'destructive',
        onPress: () => {
          const done = kind === 'weighin' ? deleteMyWeight(editing.id) : deleteMyMetric(editing.id);
          void done
            .then(() => {
              onSaved();
              onClose();
            })
            .catch((e: unknown) => Alert.alert(e instanceof Error ? e.message : 'Could not delete that entry.'));
        },
      },
    ]);
  }

  const title = editing ? `Change ${wordFor(def)} from ${formatShortDate(editing.measuredOn, today)}` : 'Log a metric';

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal={!dirty} onRequestClose={close}>
      <SafeAreaView style={styles.sheet} edges={['top', 'bottom']}>
        {/* The pinned Save stays above the keyboard. */}
        <View style={[styles.column, styles.flex, { paddingBottom: keyboardPad }]}>
          <View style={[styles.row, { paddingHorizontal: space[4], paddingTop: space[3], gap: space[2] }]}>
            <Text style={[text('screenTitle'), styles.flex]} accessibilityRole="header" testID="metric-sheet-title">
              {title}
            </Text>
            <CloseButton testID="metric-sheet-close" onPress={close} />
          </View>
          <ScrollView
            style={styles.flex}
            contentContainerStyle={{ padding: space[4], gap: space[4.5] }} keyboardShouldPersistTaps="handled">
            {!editing ? (
              <View style={{ gap: space[2.5] }} accessibilityRole="radiogroup" accessibilityLabel="What">
                <Text style={text('sectionHeading')}>What</Text>
                {typing ? (
                  <ScrollView
                    ref={chipRow.ref}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    testID="metric-chip-row"
                    onLayout={chipRow.onViewportLayout}
                    onContentSizeChange={chipRow.onContentSize}
                    onScroll={chipRow.onScroll}
                    scrollEventThrottle={16}
                    contentContainerStyle={[styles.row, { gap: space[2] }]}>
                  {choices.map(({ key: k, label }) => {
                    const on = k === key;
                    return (
                      <Pressable
                        key={k}
                        testID={`metric-chip-${k}`}
                        onLayout={(e) => chipRow.onChipLayout(k, e)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                        onPress={() => {
                          setKey(k);
                          setError(null);
                        }}
                        style={({ pressed }) => [
                          styles.chip,
                          { borderRadius: radius.pill, paddingHorizontal: space[4] },
                          on ? styles.chipOn : styles.chipOff,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={[text('sectionHeading'), on && styles.onText]}>{label}</Text>
                      </Pressable>
                    );
                  })}
                  </ScrollView>
                ) : (
                  <View style={[styles.wrap, { gap: space[2] }]}>
                  {choices.map(({ key: k, label }) => {
                    const on = k === key;
                    return (
                      <Pressable
                        key={k}
                        testID={`metric-chip-${k}`}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                        onPress={() => {
                          setKey(k);
                          setError(null);
                        }}
                        style={({ pressed }) => [
                          styles.chip,
                          { borderRadius: radius.pill, paddingHorizontal: space[4] },
                          on ? styles.chipOn : styles.chipOff,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={[text('sectionHeading'), on && styles.onText]}>{label}</Text>
                      </Pressable>
                    );
                  })}
                  </View>
                )}
              </View>
            ) : null}

            <View style={{ gap: space[2] }}>
              <Text style={text('sectionHeading')}>{def.label}</Text>
              <View style={[styles.field, { borderRadius: radius.input, paddingHorizontal: space[3.5], minHeight: buttonMinHeight[device] }]}>
                <TextInput
                  testID="metric-input"
                  accessibilityLabel={`${def.label}${unit ? ` in ${unit}` : ''}`}
                  value={value}
                  onChangeText={(v) => {
                    setValue(v);
                    if (error?.code === 'metric_invalid') setError(null);
                  }}
                  // No return key: on a number pad React Native would add a "Done" bar that covers the Save button.
                  keyboardType="decimal-pad"
                  editable={units !== null}
                  autoFocus={!editing}
                  // A dash, not "0": the serif number font made an empty "0" read as the letter "o" (build 13 review).
                  placeholder="—"
                  placeholderTextColor={palette.text2}
                  style={[text('bigNumber'), styles.input]}
                />
                <Text style={text('sectionHeading')}>{unit}</Text>
              </View>
              {/* Right under the value, so it shows above the keyboard. */}
              {error ? (
                <ErrorText testID="metric-error" code={error.code}>
                  {error.text}
                </ErrorText>
              ) : null}
            </View>

            <View style={{ gap: space[2] }}>
              <Text style={text('sectionHeading')}>Date</Text>
              <View style={[styles.row, styles.field, { borderRadius: radius.input, gap: space[1] }]}>
                <StepButton testID="metric-date-prev" direction="left" label="Previous day" onPress={() => setDate((d) => stepWeightDate(d, -1, localToday()))} />
                <Text testID="metric-date" style={[text('sectionHeading'), styles.dateText]} accessibilityLabel={`Date ${formatShortDate(date, today)}${date === today ? ', today' : ''}`}>
                  {dateText}
                </Text>
                <StepButton
                  testID="metric-date-next"
                  direction="right"
                  label="Next day"
                  disabled={date >= today}
                  onPress={() => setDate((d) => stepWeightDate(d, 1, localToday()))}
                />
              </View>
            </View>

            {last ? (
              <Text style={text('body')} testID="metric-last">
                {last}
              </Text>
            ) : null}
            {editing && clientCanDelete(editing) ? <TextButton testID="metric-delete" title="Delete this entry" destructive onPress={confirmDelete} /> : null}
          </ScrollView>
          <View style={{ padding: space[4] }}>
            <Divider edge="top" />
            <Button
              testID="metric-save"
              title={editing ? 'Save change' : `Save ${wordFor(def)}`}
              onPress={() => void save()}
              busy={saving}
              disabled={units === null || workspaceId === null || known === null}
            />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

/** The definition of a metric the sheet can log, or a built-in one's (an entry of a metric no longer shown: none). */
function defFor(choices: readonly LogChoice[], key: MetricTileKey): AnyMetricDefinition | null {
  return choices.find((c) => c.key === key)?.def ?? (isMetricKey(key) ? METRIC_CATALOGUE[key] : null);
}

function StepButton({ direction, label, onPress, testID, disabled = false }: { direction: 'left' | 'right'; label: string; onPress: () => void; testID: string; disabled?: boolean }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.step, disabled && styles.disabled, pressed && styles.pressed]}
    >
      <ChevronIcon direction={direction} size={22} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: palette.bg },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { minHeight: tapTarget.min, justifyContent: 'center', borderWidth: borderWidth.secondaryButton },
  chipOn: { backgroundColor: palette.selected, borderColor: palette.selected },
  chipOff: { backgroundColor: palette.surface, borderColor: 'transparent' },
  onText: { color: palette.bg },
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: borderWidth.secondaryButton, borderColor: palette.line, backgroundColor: palette.card },
  input: { flex: 1, minWidth: 0, paddingVertical: 8 },
  dateText: { flex: 1, textAlign: 'center' },
  step: { width: tapTarget.min, height: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  pressed: { opacity: pressedOpacity },
});

/**
 * With the keyboard up the chips are one sideways row, and the selected one can sit off the right edge (b13). Keeps it
 * in view: when the row appears and whenever the selection changes, scroll so the chip shows in full (centred where the
 * row allows). The row remounts each time the keyboard comes up, so the measurements start over with it.
 */
function useSelectedChipInView(active: boolean, selected: MetricTileKey) {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const chips = useRef(new Map<MetricTileKey, { x: number; width: number }>());
  const viewport = useRef(0);
  const content = useRef(0);
  const offset = useRef(0);
  const [measured, setMeasured] = useState(0);
  const bump = () => setMeasured((n) => n + 1);

  useEffect(() => {
    if (active) return;
    chips.current.clear();
    viewport.current = 0;
    content.current = 0;
    offset.current = 0;
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const chip = chips.current.get(selected);
    if (!chip) return;
    const x = chipScrollTarget({ chipX: chip.x, chipWidth: chip.width, viewportWidth: viewport.current, contentWidth: content.current, offset: offset.current });
    if (x === null) return;
    offset.current = x;
    ref.current?.scrollTo({ x, animated: true });
  }, [active, selected, measured]);

  return {
    ref,
    onChipLayout: (k: MetricTileKey, e: LayoutChangeEvent) => {
      const { x, width } = e.nativeEvent.layout;
      chips.current.set(k, { x, width });
      if (k === selected) bump();
    },
    onViewportLayout: (e: LayoutChangeEvent) => {
      viewport.current = e.nativeEvent.layout.width;
      bump();
    },
    onContentSize: (w: number) => {
      content.current = w;
      bump();
    },
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset.current = e.nativeEvent.contentOffset.x;
    },
  };
}

/**
 * Room to keep the pinned footer above the keyboard. React Native's KeyboardAvoidingView (and measureInWindow) measure
 * inside the page sheet, which starts below the top of the screen, so they leave the footer under the keyboard. The
 * sheet reaches the bottom of the screen and the footer sits on the bottom safe area, so the keyboard covers its
 * height minus that inset.
 */
export function useKeyboardPad(active: boolean): number {
  const { bottom } = useSafeAreaInsets();
  const [pad, setPad] = useState(0);
  useEffect(() => {
    if (!active) return;
    // Android has no keyboardWill* events, and its keyboard height leaves out the navigation bar the footer already
    // sits above, so it is the whole pad (the Android emulator check, 1 Dec 2026: the note and Save were covered).
    const android = Platform.OS === 'android';
    const show = Keyboard.addListener(android ? 'keyboardDidShow' : 'keyboardWillShow', (e) =>
      setPad(Math.max(0, e.endCoordinates.height - (android ? 0 : bottom))),
    );
    const hide = Keyboard.addListener(android ? 'keyboardDidHide' : 'keyboardWillHide', () => setPad(0));
    return () => {
      show.remove();
      hide.remove();
      setPad(0);
    };
  }, [active, bottom]);
  return pad;
}
