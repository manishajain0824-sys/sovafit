// One question on the form screen (board QN7): big chips (44 pt) where one tap answers, a row of square buttons for 0–10
// (and short number choices such as "Days a week"), a slider with its value and ends, Yes / No as two big buttons, a
// short text box and a number box. Follow-ups are indented with a rule on the left. Every tap is saved at once (the
// screen hands it to the queue); typed text is saved a moment after typing stops and when the box loses focus.
import { useEffect, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, Text, TextInput, View, type HostInstance, type LayoutChangeEvent } from 'react-native';
import { numericInputProps } from '@/lib/numeric-keyboard';
import {
  FORM_TEXT_ANSWER_MAX,
  OTHER_CHOICE,
  missingText,
  toggleChoice,
  type FormAnswer,
  type FormQuestion,
} from '@caltracker/shared';
import {
  RATING_VALUES,
  numberAnswer,
  questionLayout,
  ratingEnds,
  sliderDisplay,
  sliderEnds,
  sliderFraction,
  sliderRange,
  sliderValue,
} from '@/lib/forms-logic';
import { inputFill, palette, pressedOpacity } from '@/theme/theme';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';
import { TickIcon } from './form-icons';

const TYPING_SAVE_MS = 700;
const GAP = 8;
const SQUARE_GAP = 6;

type Props = {
  question: FormQuestion;
  answer: FormAnswer | undefined;
  onAnswer: (value: FormAnswer) => void;
  /** Shown under the title after Next found it empty ("Pick one"). */
  missing: boolean;
};

export function QuestionBlock({ question: q, answer, onAnswer, missing }: Props) {
  const { text } = useTheme();
  const layout = questionLayout(q);
  // "Type an answer" goes as soon as the box has words (review, build 12), before the typed answer is saved.
  const [typed, setTyped] = useState(false);
  return (
    <View testID={`question-${q.id}`} style={styles.question}>
      <Text style={[text('sectionHeading'), styles.title]} accessibilityRole="header">
        {q.title}
        {!q.required ? <Text style={[text('caption'), styles.optional]}> (optional)</Text> : null}
      </Text>
      {q.help ? (
        <Text testID={`help-${q.id}`} style={[text('caption'), styles.help]}>
          {q.help}
        </Text>
      ) : null}
      {q.type === 'multi' && layout === 'chips' ? <Text style={[text('caption'), styles.hint]}>Pick any</Text> : null}
      {missing && !typed ? (
        <Text testID={`missing-${q.id}`} accessibilityLiveRegion="polite" style={[text('caption'), styles.missing]}>
          {missingText(q)}
        </Text>
      ) : null}
      {layout === 'chips' ? <Chips q={q} answer={answer} onAnswer={onAnswer} /> : null}
      {layout === 'squares' ? (
        <Squares
          testPrefix={q.id}
          values={(q.options ?? []).map((o) => ({ id: o.id, label: o.label }))}
          picked={(id) => (answer?.choices ?? []).includes(id)}
          onPick={(id) => onAnswer(toggleChoice(q, answer, id))}
        />
      ) : null}
      {layout === 'rating' ? (
        <>
          <Squares
            testPrefix={q.id}
            values={RATING_VALUES.map((n) => ({ id: String(n), label: String(n) }))}
            picked={(id) => answer?.n === Number(id)}
            onPick={(id) => onAnswer(answer?.n === Number(id) ? {} : { n: Number(id) })}
          />
          <Ends ends={ratingEnds(q)} />
        </>
      ) : null}
      {layout === 'slider' ? <Slider q={q} value={answer?.n} onAnswer={onAnswer} /> : null}
      {layout === 'yesno' ? <YesNo q={q} answer={answer} onAnswer={onAnswer} /> : null}
      {layout === 'text' ? (
        <TypedBox
          testID={`text-${q.id}`}
          initial={answer?.text ?? ''}
          onTyping={setTyped}
          onSave={(t) => onAnswer(t.trim() === '' ? {} : { text: t })}
          placeholder="Type here"
        />
      ) : null}
      {layout === 'number' ? (
        <TypedBox
          testID={`number-${q.id}`}
          initial={answer?.n !== undefined ? String(answer.n) : ''}
          onTyping={setTyped}
          numeric={numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad)}
          placeholder={q.unit ? `Number (${q.unit})` : 'Number'}
          onSave={(t) => {
            const a = numberAnswer(t, q.min !== undefined && q.min < 0);
            if (a) onAnswer(a);
          }}
        />
      ) : null}
    </View>
  );
}

/** A follow-up question (shown only after the matching answer): indented, with a rule on the left. */
export function FollowUp({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.followUp}>
      <View style={styles.rule} />
      {children}
    </View>
  );
}

function Chip({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID: string }) {
  const { text, hairline } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.chip, on && styles.chipOn, hairline(), pressed && styles.pressed]}
    >
      {on ? <TickIcon size={14} color={palette.onPrimary} /> : null}
      <Text style={[text('body'), styles.chipText, on && styles.onText]}>{label}</Text>
    </Pressable>
  );
}

function Chips({ q, answer, onAnswer }: { q: FormQuestion; answer: FormAnswer | undefined; onAnswer: (a: FormAnswer) => void }) {
  const choices = answer?.choices ?? [];
  const options = [...(q.options ?? []), ...(q.other ? [{ id: OTHER_CHOICE, label: 'Other' }] : [])];
  const otherOn = choices.includes(OTHER_CHOICE);
  return (
    <>
      <View style={styles.chips}>
        {options.map((o) => (
          <Chip key={o.id} testID={`chip-${q.id}-${o.id}`} label={o.label} on={choices.includes(o.id)} onPress={() => onAnswer(toggleChoice(q, answer, o.id))} />
        ))}
      </View>
      {otherOn ? (
        <TypedBox
          testID={`other-${q.id}`}
          initial={answer?.other ?? ''}
          placeholder="Tell your coach"
          autoFocus={!answer?.other}
          onSave={(t) => {
            // Keep the chips as they are now; only the words change.
            const next: FormAnswer = { choices: answer?.choices ?? [OTHER_CHOICE] };
            if (t.trim() !== '') next.other = t;
            onAnswer(next);
          }}
        />
      ) : null}
    </>
  );
}

function useWidth(): [number, (e: LayoutChangeEvent) => void] {
  const [width, setWidth] = useState(0);
  return [width, (e) => setWidth(e.nativeEvent.layout.width)];
}

/** Square buttons in a grid: 6 a row for 0–10, all in one row when there are 7 or fewer. */
function Squares({
  values,
  picked,
  onPick,
  testPrefix,
}: {
  values: Array<{ id: string; label: string }>;
  picked: (id: string) => boolean;
  onPick: (id: string) => void;
  testPrefix: string;
}) {
  const { text, hairline } = useTheme();
  const [width, onLayout] = useWidth();
  const cols = values.length <= 7 ? values.length : 6;
  // Rounded down: a fraction of a point too wide wraps the last square onto a new row.
  const size = width > 0 ? Math.floor((width - SQUARE_GAP * (cols - 1)) / cols) : 0;
  return (
    <View style={styles.squares} onLayout={onLayout}>
      {size > 0
        ? values.map((v) => {
            const on = picked(v.id);
            return (
              <Pressable
                key={v.id}
                testID={`square-${testPrefix}-${v.id}`}
                onPress={() => onPick(v.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={v.label}
                style={({ pressed }) => [styles.square, { width: size }, on && styles.chipOn, hairline(), pressed && styles.pressed]}
              >
                <Text style={[text('body'), styles.squareText, on && styles.onText]}>{v.label}</Text>
              </Pressable>
            );
          })
        : null}
    </View>
  );
}

function Ends({ ends }: { ends: [string, string] }) {
  const { text } = useTheme();
  return (
    <View style={styles.ends}>
      <Text style={[text('caption'), styles.endText]}>{ends[0]}</Text>
      <Text style={[text('caption'), styles.endText]}>{ends[1]}</Text>
    </View>
  );
}

function YesNo({ q, answer, onAnswer }: { q: FormQuestion; answer: FormAnswer | undefined; onAnswer: (a: FormAnswer) => void }) {
  const { text, hairline } = useTheme();
  return (
    <View style={styles.yesNo}>
      {([true, false] as const).map((yes) => {
        const on = answer?.yes === yes;
        const label = yes ? 'Yes' : 'No';
        return (
          <Pressable
            key={label}
            testID={`yesno-${q.id}-${yes ? 'yes' : 'no'}`}
            onPress={() => onAnswer(on ? {} : { yes })}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={label}
            style={({ pressed }) => [styles.yesNoButton, on && styles.chipOn, hairline(), pressed && styles.pressed]}
          >
            {on ? <TickIcon size={15} color={palette.onPrimary} /> : null}
            <Text style={[text('body'), styles.yesNoText, on && styles.onText]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const THUMB = 28;

/** The slider: drag or tap the track; VoiceOver swipes up / down by one step. Saved when the finger lifts. */
function Slider({ q, value, onAnswer }: { q: FormQuestion; value: number | undefined; onAnswer: (a: FormAnswer) => void }) {
  const { text } = useTheme();
  const [width, onLayout] = useWidth();
  const [drag, setDrag] = useState<number | null>(null);
  const trackRef = useRef<HostInstance>(null);
  const left = useRef(0);
  const latest = useRef({ q, width, onAnswer });
  latest.current = { q, width, onAnswer };
  const shown = drag ?? value;
  const { min, max, step } = sliderRange(q);

  const at = (pageX: number) => {
    const { q: qq, width: w } = latest.current;
    return sliderValue(qq, w > 0 ? (pageX - left.current) / w : 0);
  };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const x = e.nativeEvent.pageX;
        trackRef.current?.measureInWindow((wx: number) => {
          left.current = wx;
          setDrag(at(x));
        });
      },
      onPanResponderMove: (e) => setDrag(at(e.nativeEvent.pageX)),
      onPanResponderRelease: (e) => {
        const v = at(e.nativeEvent.pageX);
        setDrag(null);
        latest.current.onAnswer({ n: v });
      },
      onPanResponderTerminate: () => setDrag(null),
    }),
  ).current;

  const display = shown !== undefined ? sliderDisplay(q, shown) : null;
  const fraction = shown !== undefined ? sliderFraction(q, shown) : 0;
  const nudge = (dir: 1 | -1) => {
    const base = value ?? min;
    onAnswer({ n: Math.min(max, Math.max(min, Math.round((base + dir * step) * 1000) / 1000)) });
  };
  return (
    <View>
      <Text testID={`slider-value-${q.id}`} style={styles.sliderValue}>
        {display ? display.value : '–'}
        {display?.unit ? <Text style={[text('body'), styles.sliderUnit]}> {display.unit}</Text> : null}
      </Text>
      <View
        ref={trackRef}
        testID={`slider-${q.id}`}
        onLayout={onLayout}
        style={styles.sliderBox}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={q.title}
        accessibilityValue={{ text: display ? `${display.value} ${display.unit}`.trim() : 'Not answered' }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        {...pan.panHandlers}
      >
        <View style={styles.track} />
        <View style={[styles.trackFill, { width: fraction * width }]} />
        <View style={[styles.thumb, { left: fraction * width - THUMB / 2 }, shown === undefined && styles.thumbIdle]} />
      </View>
      <Ends ends={sliderEnds(q)} />
    </View>
  );
}

/** A text box saved a moment after typing stops and when it loses focus (never on every letter). */
function TypedBox({
  initial,
  onSave,
  testID,
  placeholder,
  numeric,
  autoFocus,
  onTyping,
}: {
  initial: string;
  onSave: (text: string) => void;
  /** Told whether the box has any words, on every keystroke. */
  onTyping?: (hasText: boolean) => void;
  testID: string;
  placeholder: string;
  /** A number box: its keyboard and no word suggestions (numericInputProps). */
  numeric?: ReturnType<typeof numericInputProps>;
  autoFocus?: boolean;
}) {
  const { text, caret } = useTheme();
  const [value, setValue] = useState(initial);
  const [focused, setFocused] = useState(false);
  const saved = useRef(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const save = useRef(onSave);
  save.current = onSave;

  // The saved answer changed elsewhere (read from the server) while the box is not being typed in.
  useEffect(() => {
    if (!focused && initial !== saved.current) {
      saved.current = initial;
      setValue(initial);
    }
  }, [initial, focused]);

  const commit = (t: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (t === saved.current) return;
    saved.current = t;
    save.current(t);
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return (
    <TextInput
      selectionColor={caret}
      testID={testID}
      value={value}
      onChangeText={(t) => {
        setValue(t);
        onTyping?.(t.trim() !== '');
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => commit(t), TYPING_SAVE_MS);
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        commit(value);
      }}
      onEndEditing={() => commit(value)}
      placeholder={placeholder}
      placeholderTextColor={palette.text2}
      maxLength={FORM_TEXT_ANSWER_MAX}
      {...numeric}
      autoFocus={autoFocus}
      returnKeyType="done"
      blurOnSubmit
      style={[text('body'), styles.box, focused && styles.boxFocused]}
    />
  );
}

const styles = StyleSheet.create({
  question: { gap: 0 },
  title: { fontFamily: fontFamilyFor('sans', 800), fontSize: 17, lineHeight: 22, color: palette.text },
  optional: { fontFamily: fontFamilyFor('sans', 500), fontSize: 13 },
  // The coach's optional help line (questionnaire drawing `.help`): grey italic under the question; absent = no gap.
  help: { marginTop: 4, fontFamily: fontFamilyFor('sans', 500), fontSize: 14, lineHeight: 20, fontStyle: 'italic', color: palette.text2 },
  hint: { marginTop: 2, fontFamily: fontFamilyFor('sans', 500), fontSize: 13 },
  missing: { marginTop: 4, color: palette.error, fontFamily: fontFamilyFor('sans', 700), fontSize: 14 },
  pressed: { opacity: pressedOpacity },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, marginTop: 10 },
  chip: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: palette.line,
    backgroundColor: inputFill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  // Selected (Painter G1 `.rate span.on`, `.yn span.on`): the filled primary with its onPrimary label and tick.
  chipOn: { backgroundColor: palette.primary, borderColor: palette.primary },
  chipText: { fontFamily: fontFamilyFor('sans', 700), color: palette.text },
  onText: { color: palette.onPrimary },
  squares: { flexDirection: 'row', flexWrap: 'wrap', gap: SQUARE_GAP, marginTop: 10 },
  square: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: palette.line,
    backgroundColor: inputFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  squareText: { fontFamily: fontFamilyFor('sans', 800), fontSize: 16, color: palette.text },
  ends: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  endText: { fontFamily: fontFamilyFor('sans', 700) },
  yesNo: { flexDirection: 'row', gap: GAP, marginTop: 10 },
  yesNoButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: palette.line,
    backgroundColor: inputFill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  yesNoText: { fontFamily: fontFamilyFor('sans', 800), fontSize: 16, color: palette.text },
  sliderValue: { marginTop: 6, fontFamily: fontFamilyFor('sans', 800), fontSize: 28, color: palette.text },
  sliderUnit: { fontFamily: fontFamilyFor('sans', 700), color: palette.text2 },
  sliderBox: { height: 44, justifyContent: 'center' },
  track: { position: 'absolute', left: 0, right: 0, height: 6, borderRadius: 3, backgroundColor: palette.fill },
  trackFill: { position: 'absolute', left: 0, height: 6, borderRadius: 3, backgroundColor: palette.primary },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: inputFill,
    borderWidth: 2.5,
    borderColor: palette.primary,
  },
  thumbIdle: { borderColor: palette.line },
  box: {
    marginTop: 10,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: palette.line,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fontFamilyFor('sans', 500),
    fontSize: 16,
    color: palette.text,
  },
  boxFocused: { borderWidth: 2, borderColor: palette.primary },
  followUp: { paddingLeft: 12 },
  // The primary rule on the left (Painter G1; no green accents), as its own view (no per-side border colour: iOS could draw it in the wrong theme).
  rule: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: palette.primary },
});
