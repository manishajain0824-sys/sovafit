import { selectionProps } from '../../theme/selection';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Alert, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type LayoutChangeEvent } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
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
import { pendingEntryIdsFor } from '@/lib/pending-entry-ids';
import { useSession } from '@/lib/session';
import { clientCanDelete, clientEditKind, lastValueLine, type logChoices } from '@/lib/metrics-view';
import { formBlocks, formScrollTarget } from '@/lib/form-scroll';
import { stepWeightDate } from '@/lib/progress';
import { chipOffEdge, chipOnEdge, chipOnFill, chipOnPageText, contentMaxWidth, inputFill, palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { CloseButton } from '@/components/ui/nav-buttons';
import { closeAsking } from '@/lib/use-discard-guard';
import { useTheme } from '@/theme/use-theme';
import { Divider } from '@/components/ui/divider';
import { SheetHeader, sheetFormTop, useScrolledUnder } from '@/components/ui/sheet-header';
import { TickIcon } from '@/components/forms/form-icons';
import { hasUnsaved, inBodyScanStep, markSaved, savedLine, selectMetric, shownConfirmation, shownValue, startDrafts, typeValue, type MetricDrafts } from '@/lib/log-metric-drafts';
import { numericInputProps } from '@/lib/numeric-keyboard';

/** iPad: the docked full keyboard on its numbers page, not the floating number pad (lib/numeric-keyboard.ts). */
const isPad = Platform.OS === 'ios' && Platform.isPad;

/** A saved chip's check and its gap; CHECK_ROOM is what they add to the label's width. */
const CHECK_SIZE = 14;
const CHECK_GAP = 4;
const CHECK_ROOM = CHECK_SIZE + CHECK_GAP;

/** One metric the sheet can log (logChoices: the six built-in ones, then the custom tiles shown). */
export type LogChoice = ReturnType<typeof logChoices>[number];

/** "weight", "hips", but "VO2 max": the metric's name inside a sentence or a button. */
const wordFor = (def: AnyMetricDefinition) => def.label.toLowerCase().replace('vo2', 'VO2');

/**
 * "Log a metric" (approved log sheet, client version without the InBody scan link): pick the metric (custom tiles
 * too), type the value in the client's own unit, step the date (never past today), Save. Opened with an entry, it
 * changes or deletes that entry instead (the client's own typed values only: new Metrics entries, or weigh-ins from
 * before Metrics).
 *
 * Logging (not changing an entry), the sheet stays open after each Save: "Saved muscle mass 70.3 lb" shows in place of the value heading, that
 * metric's value is cleared and its chip gets a check, so another metric can be logged at once; Done closes it. Each
 * metric keeps its own typed value (lib/log-metric-drafts.ts): picking another chip never carries a value over.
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
  onInBodyScan,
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
  /** "InBody scan" after the chips: leaves this sheet for the InBody scan form (several values at once). */
  onInBodyScan?: () => void;
}) {
  const { text, space, radius, device, sheetTitle, hairline, caret } = useTheme();
  const today = localToday();
  const [drafts, setDraftsState] = useState<MetricDrafts<MetricTileKey>>(() => startDrafts(initialKey));
  // The drafts as of the last change, read by Save and the iPad return key: never an older render's (a return press
  // right after a save could otherwise save the cleared value again).
  const draftsRef = useRef(drafts);
  const setDrafts = (next: MetricDrafts<MetricTileKey> | ((d: MetricDrafts<MetricTileKey>) => MetricDrafts<MetricTileKey>)) => {
    draftsRef.current = typeof next === 'function' ? next(draftsRef.current) : next;
    setDraftsState(draftsRef.current);
  };
  const refocus = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (refocus.current) clearTimeout(refocus.current);
    },
    [],
  );
  const key = drafts.key;
  const value = shownValue(drafts);
  // "Saved muscle mass 70.3 lb" in place of the value's heading (no extra line: with the keyboard up on an iPhone a
  // line more pushed the date row half under the pinned Save).
  const confirmation = editing ? null : shownConfirmation(drafts);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [date, setDate] = useState<IsoDate>(today);
  const [error, setError] = useState<ShownError | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  // Kept per person and workspace until a save is confirmed, not per sheet: see lib/pending-entry-ids.ts.
  const me = useSession().session?.user.id ?? null;
  const pendingIds = useMemo(() => pendingEntryIdsFor(me && workspaceId ? `${me}:${workspaceId}` : null), [me, workspaceId]);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const keyboardPad = useKeyboardPad(visible);
  const header = useScrolledUnder();
  // The "What" chips always wrap, so every metric (custom ones too) shows at once. With the keyboard up the sheet is
  // short: the form scrolls down towards the value and the whole date row above the pinned Save (b11 review: the date
  // row was cut in half), but keeps the selected chip's row in view (useFormInView).
  const choiceKeys = choices.map((c) => c.key);
  const form = useFormInView({ visible, keyboardPad, selected: key, showChips: !editing, keys: choiceKeys }, { edge: space[1], headingGap: space[2.5], margin: space[2] });

  // The choices change with every reload (an Apple Health sync while the sheet is open): read, not a reason to reset.
  const choicesRef = useRef(choices);
  choicesRef.current = choices;

  useEffect(() => {
    if (!visible) return;
    pendingIds.opened(entriesRef.current.map((e) => e.id));
    const start = editing ? defFor(choicesRef.current, editing.metricKey) : null;
    setDrafts(startDrafts(editing?.metricKey ?? initialKey, editing && start && units ? String(metricInputValue(start, editing.value, units)) : ''));
    setDate(editing?.measuredOn ?? localToday());
    setError(null);
  }, [visible, editing, initialKey, units]);

  // A metric removed meanwhile (on another device) is no longer known: nothing to save it as.
  const known = defFor(choices, key);
  const def = known ?? METRIC_CATALOGUE.weight_kg;
  const unit = units ? metricUnit(def, units) : '';
  const last = units && !editing ? lastValueLine(entries, def, units, today, coachFirstName) : null;
  const kind = editing ? clientEditKind(editing) : null;
  // Typed (or changed) value not saved yet, for any metric: × and Done ask "Discard changes?", and swipe-down is held back.
  const startValue = editing && units ? String(metricInputValue(def, editing.value, units)) : '';
  const dirty = !saving && (editing ? value.trim() !== startValue.trim() : hasUnsaved(drafts));
  const close = () => closeAsking(dirty, onClose);
  // "InBody scan ›": values typed here and not saved yet are lost by leaving, so ask first.
  const toInBodyScan = () => {
    if (!onInBodyScan) return;
    if (inBodyScanStep(dirty) === 'go') return onInBodyScan();
    Alert.alert('Discard unsaved values?', undefined, [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: onInBodyScan },
    ]);
  };
  const dateText = date === today ? `Today, ${formatShortDate(date, today)}` : formatShortDate(date, today);

  async function save() {
    // What is saved: the selected metric, its own value, in its own unit (read now from the latest drafts).
    const now = draftsRef.current;
    const savedKey = now.key;
    const savedText = shownValue(now);
    const sdef = defFor(choicesRef.current, savedKey);
    if (savingRef.current || !units || !workspaceId || !sdef) return;
    const parsed = parseMetricInput(sdef, savedText, units);
    if (!parsed.ok) {
      setError({ code: 'metric_invalid', text: parsed.error });
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    const saved = savedLine(wordFor(sdef), metricInputValue(sdef, parsed.value, units), metricUnit(sdef, units));
    try {
      // The id that was sent: cleared by it (an edit sends the entry's own id and leaves the pending ones alone).
      const sent =
        editing && kind === 'weighin'
          ? (await saveMyWeight({ workspaceId, measuredOn: date, weightKg: parsed.value, id: editing.id }), editing.id)
          : await saveMyMetric({ workspaceId, metricKey: savedKey, measuredOn: date, value: parsed.value, id: editing?.id ?? pendingIds.idFor(savedKey, date) });
      pendingIds.saved(sent);
      onSaved();
      if (editing) {
        onClose();
        return;
      }
      // Logging: stay open for the next metric. Anything typed while saving stays (markSaved compares the text).
      setDrafts((d) => markSaved(d, savedKey, saved, savedText));
      AccessibilityInfo.announceForAccessibility(saved);
      // The keyboard normally stays up (Save keeps the focus); bring it back only if it went, a moment later, so its
      // own announcement does not cut "Saved …" short in VoiceOver.
      if (refocus.current) clearTimeout(refocus.current);
      refocus.current = setTimeout(() => {
        if (!inputRef.current?.isFocused()) inputRef.current?.focus();
      }, 800);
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
          <SheetHeader scrolled={header.scrolled}>
            <Text style={[text('screenTitle'), sheetTitle(), styles.flex]} accessibilityRole="header" testID="metric-sheet-title">
              {title}
            </Text>
            <CloseButton testID="metric-sheet-close" onPress={close} />
          </SheetHeader>
          <ScrollView
            ref={form.ref}
            style={styles.flex}
            contentContainerStyle={{ paddingHorizontal: space[4], paddingTop: sheetFormTop, paddingBottom: space[4] + form.extraBottom, gap: space[4.5] }}
            keyboardShouldPersistTaps="handled"
            onLayout={form.onViewport}
            onContentSizeChange={form.onContent}
            {...header.scrollProps}
          >
            {!editing ? (
              <View style={{ gap: space[2.5] }} accessibilityRole="radiogroup" accessibilityLabel="What" onLayout={form.onGroup}>
                <Text style={text('sectionHeading')}>What</Text>
                <View style={[styles.wrap, { gap: space[2] }]} testID="metric-chips" onLayout={form.onWrap}>
                  {choices.map(({ key: k, label }) => {
                    const on = k === key;
                    const done = drafts.saved.includes(k);
                    return (
                      <Pressable
                        key={k}
                        testID={`metric-chip-${k}`}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={done ? `${label}, saved` : label}
                        onLayout={(e) => form.onChip(k, e)}
                        onPress={() => {
                          setDrafts((d) => selectMetric(d, k));
                          setError(null);
                        }}
                        style={({ pressed }) => [
                          styles.chip,
                          // A saved chip's check takes its room from the chip's own padding (same width): the chips
                          // never move or wrap onto another row, which would push the date row under Save (#184).
                          done
                            ? { borderRadius: radius.pill, paddingLeft: space[4] - CHECK_ROOM / 2 - 1, paddingRight: space[4] - CHECK_ROOM / 2 + 1 }
                            : { borderRadius: radius.pill, paddingHorizontal: space[4] },
                          on ? styles.chipOn : styles.chipOff, hairline(),
                          pressed && styles.pressed,
                        ]}
                      >
                        <View style={[styles.row, { gap: CHECK_GAP }]}>
                          {done ? <TickIcon size={CHECK_SIZE} color={on ? chipOnPageText : palette.text} /> : null}
                          <Text style={[text('sectionHeading'), on && styles.onText]}>{label}</Text>
                        </View>
                      </Pressable>
                    );
                  })}
                  {onInBodyScan ? (
                    <Pressable
                      testID="metric-chip-inbody-scan"
                      accessibilityRole="button"
                      accessibilityHint="Opens the InBody scan form"
                      onPress={toInBodyScan}
                      style={({ pressed }) => [styles.chip, { borderRadius: radius.pill, paddingHorizontal: space[4] }, styles.chipOff, hairline(), pressed && styles.pressed]}
                    >
                      <Text style={text('sectionHeading')}>InBody scan ›</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}

            <View style={{ gap: space[2] }} onLayout={form.onValue}>
              {confirmation ? (
                <View style={[styles.row, { gap: space[1] }]} accessibilityLiveRegion="polite">
                  <TickIcon size={16} color={palette.copperText} />
                  {/* One line always: a second line would push the date row under the pinned Save (#184). */}
                  <Text style={[text('sectionHeading'), styles.flex]} testID="metric-saved" numberOfLines={1} ellipsizeMode="tail">
                    {confirmation}
                  </Text>
                </View>
              ) : (
                <Text style={text('sectionHeading')}>{def.label}</Text>
              )}
              <View style={[styles.field, { borderRadius: radius.input, paddingHorizontal: space[3.5], minHeight: buttonMinHeight[device] }]}>
                <TextInput
                  ref={inputRef}
                  selectionColor={caret}
                  {...selectionProps}
                  testID="metric-input"
                  accessibilityLabel={`${def.label}${unit ? ` in ${unit}` : ''}`}
                  value={value}
                  onChangeText={(v) => {
                    setDrafts((d) => typeValue(d, v));
                    if (error?.code === 'metric_invalid') setError(null);
                  }}
                  // iPhone: the number pad, with no return key (React Native would add a "Done" bar that covers the Save
                  // button). iPad: the full keyboard's numbers page, whose return key saves.
                  {...numericInputProps('decimal', isPad)}
                  {...(isPad
                    ? {
                        returnKeyType: 'done' as const,
                        submitBehavior: 'submit' as const,
                        // Nothing typed (just after a save): nothing to save, no "Enter the …" message.
                        onSubmitEditing: () => {
                          if (shownValue(draftsRef.current).trim() !== '') void save();
                        },
                      }
                    : null)}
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
          <View style={{ padding: space[4], gap: space[3] }}>
            <Divider edge="top" />
            <View style={[styles.row, { gap: space[3] }]}>
              {drafts.saved.length > 0 && !editing ? (
                <View style={styles.done}>
                  <Button testID="metric-done" variant="secondary" title="Done" onPress={close} />
                </View>
              ) : null}
              <View style={styles.flex}>
                <Button
                  testID="metric-save"
                  title={editing ? 'Save change' : `Save ${wordFor(def)}`}
                  onPress={() => void save()}
                  busy={saving}
                  disabled={units === null || workspaceId === null || known === null}
                />
              </View>
            </View>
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
  sheet: { flex: 1, backgroundColor: sheetFill },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { minHeight: tapTarget.min, justifyContent: 'center', borderWidth: borderWidth.secondaryButton },
  chipOn: { backgroundColor: chipOnFill, borderColor: chipOnEdge },
  // The dark refresh: the 1 px secondary edge (chipOffEdge), as Community's filters.
  chipOff: { backgroundColor: palette.surface, borderColor: chipOffEdge },
  onText: { color: chipOnPageText },
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: borderWidth.secondaryButton, borderColor: palette.line, backgroundColor: inputFill },
  input: { flex: 1, minWidth: 0, paddingVertical: 8 },
  dateText: { flex: 1, textAlign: 'center' },
  // Done is short: Save keeps most of the row, so "Save muscle mass" stays on one line on an iPhone.
  done: { width: 104 },
  step: { width: tapTarget.min, height: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  pressed: { opacity: pressedOpacity },
});

/**
 * With the keyboard up the form scrolls down towards its end, so the value, the whole date row and the last value show
 * above the pinned Save, but no further than the selected chip's row (on an iPhone SE "Weight" went under the header,
 * head coach check 3 Dec 2026), and the top edge never cuts a chip row in half (lib/form-scroll.ts). Down again,
 * nothing moves.
 */
function useFormInView(
  { visible, keyboardPad, selected, showChips, keys }: { visible: boolean; keyboardPad: number; selected: MetricTileKey; showChips: boolean; keys: readonly string[] },
  { edge, headingGap, margin }: { edge: number; headingGap: number; margin: number },
) {
  const active = visible && keyboardPad > 0;
  // Read when the scroll runs, not a reason to run it (a new array every render).
  const shown = useRef({ showChips, keys });
  shown.current = { showChips, keys };
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const first = useRef(true);
  const [extraBottom, setExtraBottom] = useState(0);
  const extraRef = useRef(0);
  const at = useRef(emptyLayout());

  // The sheet stays mounted when closed (only the Modal's content goes): forget what was measured, so the next opening
  // (another metric list, or changing an entry: no chips) never steers by old positions.
  useEffect(() => {
    if (!visible) at.current = emptyLayout();
  }, [visible]);

  useEffect(() => {
    if (!active) {
      first.current = true;
      extraRef.current = 0;
      setExtraBottom(0);
      return;
    }
    // iOS first scrolls the focused value into view itself, once the keyboard is up; scrolling before that is undone.
    // So: after it (~700 ms) when the keyboard comes up, sooner when another metric is picked with it up.
    let scroll: ReturnType<typeof setTimeout> | undefined;
    const t = setTimeout(() => {
      const { viewport, content, groupY, wrapY, valueBottom, chips } = at.current;
      if (viewport <= 0) return;
      const { blocks, keep } = formBlocks({ ...shown.current, chips, selected, groupY, wrapY, headingGap });
      const plan = formScrollTarget({
        viewport,
        contentHeight: content - extraRef.current,
        blocks,
        keep,
        mustShowBottom: valueBottom + margin,
        edge,
      });
      const grow = plan.extraBottom !== extraRef.current;
      extraRef.current = plan.extraBottom;
      setExtraBottom(plan.extraBottom);
      // Room added at the end first needs a layout pass before the scroll can reach it.
      scroll = setTimeout(() => ref.current?.scrollTo({ y: plan.offset, animated: true }), grow ? 60 : 0);
    }, first.current ? 700 : 250);
    first.current = false;
    return () => {
      clearTimeout(t);
      if (scroll) clearTimeout(scroll);
    };
  }, [active, keyboardPad, selected, edge, headingGap, margin]);

  const y = (e: LayoutChangeEvent) => e.nativeEvent.layout.y;
  return {
    ref,
    extraBottom,
    onViewport: (e: LayoutChangeEvent) => {
      at.current.viewport = e.nativeEvent.layout.height;
    },
    onContent: (_w: number, h: number) => {
      at.current.content = h;
    },
    onGroup: (e: LayoutChangeEvent) => {
      at.current.groupY = y(e);
    },
    onWrap: (e: LayoutChangeEvent) => {
      at.current.wrapY = y(e);
    },
    onChip: (key: string, e: LayoutChangeEvent) => {
      at.current.chips.set(key, { y: y(e), height: e.nativeEvent.layout.height });
    },
    onValue: (e: LayoutChangeEvent) => {
      at.current.valueBottom = y(e) + e.nativeEvent.layout.height;
    },
  };
}

function emptyLayout() {
  return { viewport: 0, content: 0, groupY: 0, wrapY: 0, valueBottom: 0, chips: new Map<string, { y: number; height: number }>() };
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
