// Small sheets of the logging flow: Finish workout?, last time's numbers, and what a set tag means.
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { tapTarget } from '@caltracker/design-tokens';
import { FEELINGS, type Feeling } from '@caltracker/shared';
import { Button, TextButton, TextField } from '@/components/ui';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { CloseButton, SheetHeader } from '@/components/ui/nav-buttons';
import { Divider } from '@/components/ui/divider';
import { sheetMaxHeight } from '@/components/log-v2/history-sheet';
import { sheetDraft, type FinishModel, type SubstituteCard } from '@/lib/log-flow-model';
import { contentMaxWidth, palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { bottomSheetStyle, sheetOptionStyle } from '@/components/ui/painter-logger';

const NOTE_MAX = 1900;

/** A sheet from the bottom with a title and some lines. The grey ×, or tapping outside, closes it. */
export function InfoSheet({
  title,
  subtitle,
  lines,
  testID,
  onClose,
}: {
  /** Null hides it. */
  title: string | null;
  /** A smaller line under the title (the exercise on the Last time sheet). */
  subtitle?: string;
  lines: string[];
  testID: string;
  onClose: () => void;
}) {
  const { text, space, radius, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return (
    <BottomSheet visible={title !== null} onClose={onClose} sheetStyle={[styles.sheet, bottomSheetStyle(scheme), { maxHeight: sheetMaxHeight(height, insets.top), borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card }]}>
      <View testID={testID} style={[styles.column, styles.shrink, { gap: space[3], padding: space[4.5] }]}>
        <SheetHeader title={title ?? ''} closeTestID={`${testID}-ok`} onClose={onClose} />
        {/* At the largest text the lines scroll; the title and X stay put. */}
        <ScrollView testID={`${testID}-scroll`} style={styles.tall} contentContainerStyle={{ gap: space[3] }}>
          {subtitle ? (
            <Text testID={`${testID}-subtitle`} style={[text('sectionHeading'), styles.soft]}>
              {subtitle}
            </Text>
          ) : null}
          {lines.map((l, i) => (
            <Text key={i} style={text('body')}>
              {l}
            </Text>
          ))}
        </ScrollView>
      </View>
    </BottomSheet>
  );
}

/**
 * "Remove exercise" at the bottom of the Swap sheets (the library picker and the substitute sheet), set apart by a line
 * and in red: the exercise ··· menu is gone (coach advisor, 30 Nov), so this is where it lives now. The screen asks to
 * confirm, as before.
 */
export function RemoveExerciseButton({
  onPress,
  note = null,
  maxScale,
}: {
  onPress: () => void;
  note?: { label: string; onPress: () => void } | null;
  /** The largest text size "Remove exercise" grows to (pinned under the picker's list: one line). */
  maxScale?: number;
}) {
  const { space } = useTheme();
  return (
    <View style={{ paddingTop: space[3] }}>
      <Divider edge="top" />
      {/* A superset exercise's note lives here too (its card has no Note chip). */}
      {note ? <TextButton testID="swap-note" title={note.label} onPress={note.onPress} /> : null}
      <TextButton testID="swap-remove-exercise" title="Remove exercise" destructive onPress={onPress} {...(maxScale ? { maxScale } : {})} />
    </View>
  );
}

/** "Which one are you doing?": the planned exercise or the coach's substitute. Tapping a card chooses it. */
export function SubstituteSheet({
  context,
  cards,
  onChoose,
  onClose,
  onRemove = null,
  note = null,
}: {
  /** "Resistance Training · Superset 3"; null hides the sheet. */
  context: string | null;
  cards: SubstituteCard[];
  onChoose: (substituteId: string | null) => void;
  onClose: () => void;
  /** "Remove exercise" at the bottom; null hides it (read only). */
  onRemove?: (() => void) | null;
  /** "Note for Luca" above Remove (a superset exercise); null hides it. */
  note?: { label: string; onPress: () => void } | null;
}) {
  const { text, space, radius, scheme } = useTheme();
  return (
    <BottomSheet visible={context !== null} onClose={onClose} sheetStyle={[styles.sheet, bottomSheetStyle(scheme), { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card }]}>
      <View testID="substitute-sheet" style={[styles.column, { gap: space[3], padding: space[4.5] }]}>
        <View style={[styles.headRow, { gap: space[2] }]}>
          <Text style={[text('caption'), styles.flex]}>{context ?? ''}</Text>
          <CloseButton testID="substitute-cancel" onPress={onClose} />
        </View>
        <Text style={text('screenTitle')} accessibilityRole="header">
          Which one are you doing?
        </Text>
        <Text style={text('body')}>Your coach added a substitute for when the machine is taken.</Text>
        {cards.map((c, i) => (
          <Pressable
            key={c.substituteId ?? 'planned'}
            testID={c.substituteId === null ? 'sub-option-planned' : `sub-option-${i}`}
            onPress={() => (c.chosen ? onClose() : onChoose(c.substituteId))}
            accessibilityRole="button"
            accessibilityState={{ selected: c.chosen }}
            accessibilityLabel={`${c.kind}: ${c.name}, ${c.summary}${c.chosen ? '. Doing this one' : ''}`}
            style={({ pressed }) => [
              styles.card,
              sheetOptionStyle(c.chosen, scheme, true).box,
              { borderRadius: radius.card, padding: space[3], gap: space[1] / 2 },
              pressed && { opacity: pressedOpacity },
            ]}
          >
            <Text style={[text('caption'), styles.ink]}>{c.chosen ? `${c.kind} · doing this one` : c.kind}</Text>
            <Text style={[text('sectionHeading'), styles.ink]}>{`${c.name}${c.chosen ? '' : '  ›'}`}</Text>
            <Text style={[text('caption'), styles.ink]}>{c.summary}</Text>
            {c.note ? <Text style={[text('caption'), styles.ink]}>{`Coach: ${c.note}`}</Text> : null}
          </Pressable>
        ))}
        <Text style={text('caption')}>Your coach will see which one you did.</Text>
        {onRemove ? <RemoveExerciseButton onPress={onRemove} note={note} /> : null}
      </View>
    </BottomSheet>
  );
}

/**
 * Finish workout?: how many sets are done (unticked ones are saved as not done), How did it feel?, a note for the
 * coach, then Keep going or Finish. With nothing ticked it can only be discarded.
 */
export function FinishSheet({
  visible,
  model,
  initialFeel,
  initialNote,
  busy,
  onKeepGoing,
  onSaveDraft,
  onFinish,
  onDiscard,
  coachName,
}: {
  visible: boolean;
  model: FinishModel;
  /** The coach's first name ("Demo sees this."), or null ("Your coach"). */
  coachName: string | null;
  initialFeel: Feeling | null;
  initialNote: string;
  busy: boolean;
  /** Keep going, or the sheet closed: the feeling and note so far, to keep as a draft. */
  onKeepGoing: (feel: Feeling | null, note: string) => void;
  /** The note box was left: save the feeling and note so far, keeping the sheet open. */
  onSaveDraft: (feel: Feeling | null, note: string) => void;
  onFinish: (feel: Feeling | null, note: string) => void;
  onDiscard: () => void;
}) {
  const { text, space, radius, scheme } = useTheme();
  const [feel, setFeel] = useState<Feeling | null>(initialFeel);
  const [note, setNote] = useState(initialNote);
  // Start from the saved note only as the sheet opens: a change of the saved note while it is open (the save on
  // blur, a sync) must not overwrite what the client is typing.
  const wasVisible = useRef(false);
  useEffect(() => {
    const next = sheetDraft({ wasVisible: wasVisible.current, visible, draft: { feel, note }, saved: { feel: initialFeel, note: initialNote } });
    wasVisible.current = visible;
    if (next.feel !== feel) setFeel(next.feel);
    if (next.note !== note) setNote(next.note);
    // Only the opening matters; feel and note are read, not watched.
  }, [visible]);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={() => onKeepGoing(feel, note)}>
      <SafeAreaView style={styles.fill} edges={['top', 'bottom']}>
        <ScrollView testID="finish-sheet" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={[styles.column, { padding: space[4], gap: space[4] }]}>
          {/* × keeps going (the feeling and note are kept as a draft), like swipe-down. */}
          <SheetHeader title="Finish workout?" closeTestID="finish-close" onClose={() => onKeepGoing(feel, note)} />
          {model.headline || model.unticked ? (
            <Text testID="finish-count" style={text('body')}>
              {[model.headline, model.unticked].filter(Boolean).join(' · ')}
            </Text>
          ) : null}
          {model.noneDone ? (
            <>
              <Text testID="finish-none" style={text('sectionHeading')}>
                Complete at least one set to finish.
              </Text>
              <Button testID="finish-keep-going" title="Keep going" onPress={() => onKeepGoing(feel, note)} />
              <TextButton testID="finish-discard" title="Discard workout" destructive onPress={onDiscard} />
            </>
          ) : (
            <>
              <View style={{ gap: space[2] }} accessibilityRole="radiogroup" accessibilityLabel="How did it feel?">
                <Text style={text('sectionHeading')}>{`How did it feel? ${coachName ?? 'Your coach'} sees this.`}</Text>
                <View style={[styles.feelings, { gap: space[2] }]}>
                  {FEELINGS.map((f) => {
                    const on = feel === f;
                    return (
                      <Pressable
                        key={f}
                        testID={`feel-${f}`}
                        onPress={() => setFeel(on ? null : f)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on, checked: on }}
                        style={({ pressed }) => [
                          styles.feel,
                          sheetOptionStyle(on, scheme).box,
                          { borderRadius: radius.pill, paddingHorizontal: space[3] },
                          pressed && { opacity: pressedOpacity },
                        ]}
                      >
                        <Text style={[text('sectionHeading'), sheetOptionStyle(on, scheme).text]}>{f}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <TextField
                label={`Note for ${coachName ?? 'your coach'} (optional)`}
                testID="finish-note"
                value={note}
                onChangeText={setNote}
                onBlur={() => onSaveDraft(feel, note)}
                multiline
                maxLength={NOTE_MAX}
              />
              <View style={[styles.actions, { gap: space[3] }]}>
                <View style={styles.flex}>
                  <Button testID="finish-keep-going" variant="secondary" title="Keep going" onPress={() => onKeepGoing(feel, note)} />
                </View>
                <View style={styles.flex}>
                  <Button testID="finish-confirm" title="Finish" busy={busy} ph-label="log_finish_confirm" onPress={() => onFinish(feel, note)} />
                </View>
              </View>
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  soft: { color: palette.text2 },
  fill: { flex: 1, backgroundColor: palette.bg },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  sheet: { backgroundColor: sheetFill },
  // A short sheet stays as tall as its content; a tall one shrinks to the room there is.
  shrink: { flexShrink: 1 },
  tall: { flexGrow: 0, flexShrink: 1 },
  feelings: { flexDirection: 'row', flexWrap: 'wrap' },
  // Painter G1: nest options, the chosen feeling filled primary (sheetOptionStyle).
  feel: { minHeight: tapTarget.min, justifyContent: 'center' },
  ink: { color: palette.ink },
  actions: { flexDirection: 'row' },
  // Chosen = the 1.5 px primary edge on the nest fill (sheetOptionStyle outline; lime is only for creating).
  card: { minHeight: tapTarget.logging },
  headRow: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
});
