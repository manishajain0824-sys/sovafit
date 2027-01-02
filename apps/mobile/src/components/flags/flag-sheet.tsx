import { selectionProps } from '../../theme/selection';
import { useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import {
  BODY_REGIONS,
  FLAG_NOTE_MAX_LENGTH,
  FLAG_TYPES,
  FLAG_TYPE_LABELS,
  MY_FLAG_SIDE_LABELS,
  addDays,
  defaultFlagSide,
  flagPlace,
  flagTitle,
  formatShortDate,
  localToday,
  myFlagSides,
  planMyFlagSave,
  validateMyFlag,
  type BodyRegionId,
  type FlagSide,
  type FlagType,
  type IsoDate,
  type MyFlag,
} from '@caltracker/shared';
import { Segmented } from '@/components/progress/parts';
import { Button, ErrorText, TextButton } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/icons';
import { CloseButton } from '@/components/ui/nav-buttons';
import { Divider } from '@/components/ui/divider';
import { SheetHeader, sheetFormTop, useScrolledUnder } from '@/components/ui/sheet-header';
import { MY_FLAG_SAVE_FAILED, deleteMyFlag, saveMyFlag, setMyFlagHealed } from '@/lib/my-flags-api';
import { closeAsking } from '@/lib/use-discard-guard';
import { chipOffEdge, chipOnEdge, chipOnFill, chipOnPageText, contentMaxWidth, inputFill, palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** Where a new flag starts: the body part tapped (and the side), or nothing (pick from the list). */
export type FlagStart = { region: BodyRegionId; side: 'L' | 'R' | 'none' } | null;

const EARLIEST: IsoDate = '2000-01-01';
const stepDate = (d: IsoDate, days: number, today: IsoDate): IsoDate => {
  const next = addDays(d, days);
  return next > today ? today : next < EARLIEST ? EARLIEST : next;
};

/**
 * Add or change one injury (You tab mockup, screen 3): the body part's name, which side, what it is, since when and
 * an optional note for the coach; "Save · Luca is told". Opened on a flag the client added, it also heals, reopens or
 * deletes it. A coach-added flag never opens here (it is read-only for the client).
 */
export function FlagSheet({
  visible,
  workspaceId,
  coachFirstName,
  start,
  editing,
  existing = [],
  onClose,
  onSaved,
}: {
  visible: boolean;
  workspaceId: string | null;
  coachFirstName: string | null;
  start: FlagStart;
  editing: MyFlag | null;
  /** The client's flags, so a new one that matches an open one changes or keeps it instead of adding a second. */
  existing?: readonly MyFlag[];
  onClose: () => void;
  /** After any change; the words are for the status line ("Right knee saved. Luca is told."). */
  onSaved: (message: string) => void;
}) {
  const { text, space, radius, sheetTitle, hairline, caret } = useTheme();
  const today = localToday();
  const coach = coachFirstName ?? 'your coach';
  const [region, setRegion] = useState<BodyRegionId | null>(null);
  const [side, setSide] = useState<FlagSide>('L');
  const [type, setType] = useState<FlagType>('pain');
  const [since, setSince] = useState<IsoDate>(today);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'heal' | 'delete' | null>(null);
  const busyRef = useRef(false);
  const keyboardPad = useKeyboardPad(visible);
  const header = useScrolledUnder();

  useEffect(() => {
    if (!visible) return;
    const r = editing ? (editing.region as BodyRegionId) : (start?.region ?? null);
    setRegion(r);
    setSide(editing ? editing.side : r ? defaultFlagSide(r, start?.side === 'L' || start?.side === 'R' ? start.side : undefined) : 'L');
    setType(editing?.type ?? 'pain');
    setSince(editing?.since ?? localToday());
    setNote(editing?.clientNote ?? '');
    setError(null);
  }, [visible, editing, start]);

  const sides = region ? myFlagSides(region) : [];
  const dirty =
    busy === null &&
    (editing
      ? region !== editing.region || side !== editing.side || type !== editing.type || since !== editing.since || note.trim() !== editing.clientNote.trim()
      : note.trim() !== '' || (start === null && region !== null));
  const close = () => closeAsking(dirty, onClose);
  const place = region ? flagPlace({ region, side }) : null;
  // "Right knee": the place follows the side picked below.
  const title = place ?? 'Where is it?';

  async function run(kind: 'save' | 'heal' | 'delete', work: () => Promise<void>, message: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(kind);
    setError(null);
    try {
      await work();
      onSaved(message);
      onClose();
    } catch {
      setError(MY_FLAG_SAVE_FAILED);
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  function save() {
    if (!workspaceId) return;
    const checked = validateMyFlag({ region, side, type, since, note }, localToday());
    if (!checked.ok) return setError(checked.error);
    const v = checked.value;
    const input = { region: v.region!, side: v.side, type: v.type, since: v.since, note: v.note };
    if (editing && !dirty) {
      // Opened and saved with nothing changed: save nothing, and don't say the coach is told.
      onSaved('No changes.');
      onClose();
      return;
    }
    const plan = editing ? ({ kind: 'update', id: editing.id } as const) : planMyFlagSave(existing, input);
    if (plan.kind === 'same') {
      // Already on the map as it is: nothing to save, and the coach gets no second notice.
      onSaved(`${flagTitle(plan.flag)} is already on your map.`);
      onClose();
      return;
    }
    const match = plan.kind === 'update' && !editing ? existing.find((f) => f.id === plan.id) : undefined;
    // Reusing an open flag keeps its date unless the new one is earlier, and its words unless there are new ones.
    const merged = match ? { ...input, since: input.since < match.since ? input.since : match.since, note: input.note || match.clientNote } : input;
    void run(
      'save',
      () => saveMyFlag(workspaceId, merged, plan.kind === 'update' ? plan.id : undefined).then(() => undefined),
      `${flagPlace(v)} saved. ${coachFirstName ?? 'Your coach'} is told.`,
    );
  }

  function heal() {
    if (!editing) return;
    const healed = editing.status === 'open';
    void run('heal', () => setMyFlagHealed(editing.id, healed, localToday()), healed ? `${flagPlace(editing)} marked healed.` : `${flagPlace(editing)} is open again.`);
  }

  function confirmDelete() {
    if (!editing) return;
    Alert.alert(`Delete “${flagPlace(editing)}”?`, `This removes it for you and ${coach}. It can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void run('delete', () => deleteMyFlag(editing.id), `${flagPlace(editing)} deleted.`) },
    ]);
  }

  const sinceText = since === today ? `Today, ${formatShortDate(since, today)}` : formatShortDate(since, today);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal={!dirty} onRequestClose={close}>
      <SafeAreaView style={styles.sheet} edges={['top', 'bottom']}>
        <View style={[styles.column, styles.flex, { paddingBottom: keyboardPad }]}>
          <SheetHeader scrolled={header.scrolled}>
            <Text style={[text('screenTitle'), sheetTitle(), styles.flex]} accessibilityRole="header" testID="flag-sheet-title">
              {title}
            </Text>
            <CloseButton testID="flag-sheet-close" onPress={close} />
          </SheetHeader>
          <ScrollView
            style={styles.flex}
            contentContainerStyle={{ paddingHorizontal: space[4], paddingTop: sheetFormTop, paddingBottom: space[4], gap: space[4.5] }}
            keyboardShouldPersistTaps="handled"
            {...header.scrollProps}
          >
            {!editing && start === null ? (
              <View style={{ gap: space[2.5] }} accessibilityRole="radiogroup" accessibilityLabel="Where is it?">
                {region ? <Text style={text('sectionHeading')}>Where</Text> : null}
                <View style={[styles.wrap, { gap: space[2] }]}>
                  {BODY_REGIONS.map((r) => {
                    const on = r.id === region;
                    return (
                      <Pressable
                        key={r.id}
                        testID={`flag-region-${r.id}`}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                        onPress={() => {
                          setRegion(r.id);
                          setSide(defaultFlagSide(r.id));
                          setError(null);
                        }}
                        style={({ pressed }) => [styles.chip, { borderRadius: radius.pill, paddingHorizontal: space[3.5] }, on ? styles.chipOn : styles.chipOff, hairline(), pressed && styles.pressed]}
                      >
                        <Text style={[text('body'), on && styles.onText]}>{r.name}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {region ? (
              <>
                {sides.length > 1 ? (
                  <View style={{ gap: space[2] }}>
                    <Text style={text('sectionHeading')}>Which side?</Text>
                    <Segmented options={sides.map((s) => ({ key: s, label: MY_FLAG_SIDE_LABELS[s] }))} value={side} onChange={setSide} label="Which side?" testIDPrefix="flag-side" />
                  </View>
                ) : null}
                <View style={{ gap: space[2] }}>
                  <Text style={text('sectionHeading')}>What is it?</Text>
                  <Segmented options={FLAG_TYPES.map((t) => ({ key: t, label: FLAG_TYPE_LABELS[t] }))} value={type} onChange={setType} label="What is it?" testIDPrefix="flag-type" />
                </View>
                <View style={{ gap: space[2] }}>
                  <Text style={text('sectionHeading')}>Since</Text>
                  <View style={[styles.row, styles.field, { borderRadius: radius.input, gap: space[1] }]}>
                    <Step testID="flag-since-week-back" label="A week earlier" icon="«" onPress={() => setSince((d) => stepDate(d, -7, localToday()))} />
                    <Step testID="flag-since-prev" label="Previous day" onPress={() => setSince((d) => stepDate(d, -1, localToday()))} direction="left" />
                    <Text testID="flag-since" style={[text('sectionHeading'), styles.dateText]} accessibilityLabel={`Since ${formatShortDate(since, today)}${since === today ? ', today' : ''}`}>
                      {sinceText}
                    </Text>
                    <Step testID="flag-since-next" label="Next day" direction="right" disabled={since >= today} onPress={() => setSince((d) => stepDate(d, 1, localToday()))} />
                    <Step testID="flag-since-week-next" label="A week later" icon="»" disabled={since >= today} onPress={() => setSince((d) => stepDate(d, 7, localToday()))} />
                  </View>
                </View>
                <View style={{ gap: space[2] }}>
                  <Text style={text('sectionHeading')}>{`Anything ${coach} should know? (optional)`}</Text>
                  <TextInput
                    selectionColor={caret}
                    {...selectionProps}
                    testID="flag-note"
                    accessibilityLabel={`Anything ${coach} should know? Optional`}
                    value={note}
                    onChangeText={(v) => setNote(v.slice(0, FLAG_NOTE_MAX_LENGTH))}
                    multiline
                    placeholder="When does it hurt? What makes it worse?"
                    placeholderTextColor={palette.text2}
                    style={[text('body'), styles.field, styles.note, { borderRadius: radius.input, padding: space[3] }]}
                  />
                </View>
              </>
            ) : null}
            {error ? (
              <ErrorText testID="flag-error" code="record_save_failed">
                {error}
              </ErrorText>
            ) : null}
            {editing ? (
              <View style={{ gap: space[2] }}>
                <Button
                  testID="flag-heal"
                  variant="secondary"
                  title={editing.status === 'open' ? 'Mark healed' : 'Not healed after all'}
                  onPress={heal}
                  busy={busy === 'heal'}
                  disabled={busy !== null}
                />
                <TextButton testID="flag-delete" title="Delete this injury" destructive onPress={confirmDelete} />
              </View>
            ) : null}
          </ScrollView>
          <View style={{ padding: space[4] }}>
            <Divider edge="top" />
            <Button
              testID="flag-save"
              title={`Save · ${coachFirstName ?? 'Your coach'} is told`}
              onPress={save}
              busy={busy === 'save'}
              disabled={workspaceId === null || region === null || (busy !== null && busy !== 'save')}
            />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function Step({ label, onPress, testID, direction, icon, disabled = false }: { label: string; onPress: () => void; testID: string; direction?: 'left' | 'right'; icon?: string; disabled?: boolean }) {
  const { text } = useTheme();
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
      {direction ? <ChevronIcon direction={direction} size={22} /> : <Text style={text('sectionHeading')}>{icon}</Text>}
    </Pressable>
  );
}

/** Room to keep the pinned Save above the keyboard (same as the Log a metric sheet). */
function useKeyboardPad(active: boolean): number {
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
  field: { borderWidth: borderWidth.secondaryButton, borderColor: palette.line, backgroundColor: inputFill },
  note: { minHeight: 96, textAlignVertical: 'top', color: palette.text },
  dateText: { flex: 1, textAlign: 'center' },
  step: { width: tapTarget.min, height: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  pressed: { opacity: pressedOpacity },
});
