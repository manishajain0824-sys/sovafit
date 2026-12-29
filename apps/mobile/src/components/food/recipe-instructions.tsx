import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type TextInputProps } from 'react-native';
import {
  RECIPE_LIMITS,
  cursorMoved,
  markRuns,
  redoText,
  startTextEditor,
  styleIsOn,
  tapNumbers,
  tapStyle,
  typeText,
  undoText,
  type TextEditor,
  type TextEditorStep,
  type TextMark,
  type TextSelection,
} from '@caltracker/shared';
import { Card } from '@/components/ui';
import { Divider } from '@/components/ui/divider';
import { howToCount } from '@/lib/recipe-steps';
import { italicLetter } from '@/theme/italic';
import { palette, pressedOpacity } from '@/theme/theme';
import { FoodInput } from './food-input';
import { font, foodText, runFont } from './food-type';
import { NumberedListIcon, RedoIcon, UndoIcon } from './icons';

type Doc = { text: string; marks: TextMark[] };

/** How long the cursor is held where a button put it; after that the text box moves it itself again. */
const HOLD_MS = 60;

/**
 * Step 3's hero card, as drawn: the title, Bold / Italic / numbered list / Undo / Redo over the text box, and how much of
 * it is used ("176/4,000"). `start` is read once: give the card a new `key` to open another text.
 */
export function InstructionsCard({ start, onChange, typing }: { start: Doc; onChange: (doc: Doc) => void; typing: TextInputProps }) {
  const [editor, setEditor] = useState<TextEditor>(() => startTextEditor(start, RECIPE_LIMITS.howToMax));
  const [selection, setSelection] = useState<TextSelection>({ start: start.text.length, end: start.text.length });
  // iPhone autocorrect sends two changes before the screen is drawn again: the second must build on the first.
  const live = useRef({ editor, selection });
  // Set only while a button moves the cursor (Android also drops the selection after Bold).
  const [hold, setHold] = useState<TextSelection | undefined>(undefined);
  useEffect(() => {
    if (!hold) return;
    const timer = setTimeout(() => setHold(undefined), HOLD_MS);
    return () => clearTimeout(timer);
  }, [hold]);

  // iPhone sends the cursor of a typed change after we moved it on (past a new "2. "): that one late report is ignored.
  const late = useRef<number | null>(null);

  const show = (next: TextEditor) => {
    const changed = next.doc !== live.current.editor.doc;
    live.current.editor = next;
    setEditor(next);
    if (changed) onChange(next.doc);
  };
  const moveTo = (to: TextSelection) => {
    live.current.selection = to;
    setSelection(to);
  };
  const run = (step: TextEditorStep) => {
    show(step.editor);
    if (!step.selection) return;
    moveTo(step.selection);
    setHold({ ...step.selection });
  };
  /** The selection, never past the end of the text (an Undo can shorten it). */
  const selected = (): TextSelection => {
    const { editor: now, selection: s } = live.current;
    const end = now.doc.text.length;
    return { start: Math.min(s.start, end), end: Math.min(s.end, end) };
  };

  const typed = (next: string) => {
    const before = selected();
    const typedTo = next.length - (live.current.editor.doc.text.length - before.end);
    const step = typeText(live.current.editor, next, before);
    // A cursor still held from the change before would pull this one back.
    setHold(undefined);
    late.current = step.selection && step.selection.start !== typedTo ? typedTo : null;
    run(step);
  };
  const cursorAt = (to: TextSelection) => {
    const old = late.current;
    late.current = null;
    if (old !== null && to.start === old && to.end === old) return;
    moveTo(to);
    show(cursorMoved(live.current.editor, to));
  };

  const { text, marks } = editor.doc;
  const count = howToCount(text);
  const canUndo = editor.past.length > 0;
  const canRedo = editor.next.length > 0;
  return (
    <Card variant="hero" style={styles.card}>
      <Text style={font(800, 16)} accessibilityRole="header">
        Instructions
      </Text>
      <View style={styles.box}>
        <View style={styles.tools}>
          <Tool label="Bold" testID="recipe-howto-bold" on={styleIsOn(editor, 'b', selection)} onPress={() => run(tapStyle(live.current.editor, 'b', selected()))}>
            <Text style={font(800, 16)}>B</Text>
          </Tool>
          <Tool label="Italic" testID="recipe-howto-italic" on={styleIsOn(editor, 'i', selection)} onPress={() => run(tapStyle(live.current.editor, 'i', selected()))}>
            <Text style={[font(800, 16), italicLetter]}>I</Text>
          </Tool>
          <Tool label="Numbered list" testID="recipe-howto-list" onPress={() => run(tapNumbers(live.current.editor, selected()))}>
            <NumberedListIcon />
          </Tool>
          <Tool label="Undo" testID="recipe-howto-undo" off={!canUndo} onPress={() => run(undoText(live.current.editor, selected()))}>
            <UndoIcon />
          </Tool>
          <Tool label="Redo" testID="recipe-howto-redo" off={!canRedo} onPress={() => run(redoText(live.current.editor, selected()))}>
            <RedoIcon />
          </Tool>
          <Divider />
        </View>
        {/* The text is drawn as styled parts inside the box (no `value`), so bold and italic show while typing. */}
        <FoodInput
          {...typing}
          testID="recipe-howto-input"
          accessibilityLabel="Instructions"
          selection={hold}
          onSelectionChange={(e) => cursorAt(e.nativeEvent.selection)}
          onChangeText={typed}
          maxLength={RECIPE_LIMITS.howToMax}
          autoCapitalize="sentences"
          multiline
          style={[font(500, 15), styles.input]}
        >
          <Text>
            {markRuns(text, marks).map((r, i) => (
              <Text key={i} style={runFont(r, 15)}>
                {r.text}
              </Text>
            ))}
          </Text>
        </FoodInput>
        <Text testID="recipe-howto-count" accessibilityLabel={count.spoken} style={[font(500, 12), foodText.muted, styles.count]}>
          {count.shown}
        </Text>
      </View>
    </Card>
  );
}

/** One button of the row. `off` is only read out: a truly disabled button would let the tap through and close the keyboard. */
function Tool({ label, testID, on, off, onPress, children }: { label: string; testID: string; on?: boolean; off?: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on, disabled: off }}
      testID={testID}
      style={({ pressed }) => [styles.tool, pressed && { opacity: pressedOpacity }]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 10 },
  box: { borderRadius: 12, borderWidth: 1.5, borderColor: palette.line, backgroundColor: palette.card, overflow: 'hidden' },
  tools: { flexDirection: 'row' },
  tool: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 250, lineHeight: 24, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 6, textAlignVertical: 'top' },
  count: { textAlign: 'right', paddingHorizontal: 10, paddingBottom: 8 },
});
