import { selectionProps } from '../../theme/selection';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, TextInput, View, type HostInstance, type TextInputProps } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { buttonMinHeight, tapTarget } from '@caltracker/design-tokens';
import { inputFill, palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useRevealOnFocus } from './screen';
import type { ErrorCode } from '@caltracker/shared';
import { errorTextContent, reportErrorShown } from '@/lib/error-shown';

type TextFieldProps = TextInputProps & {
  label: string;
  testID: string;
  /** Short help under the field, e.g. "At least 10 characters". */
  hint?: string;
  /** The field's error, shown under it in red with ⚠ (UI rules §9.6). */
  error?: ErrorCode | null | undefined;
  /** Fixed copy for that error instead of the code's catalogue message (never a raw server message). */
  errorText?: string | undefined;
  /** A password: hidden, with a show/hide eye in the field (`eyeTestID` names the eye). */
  password?: boolean;
  eyeTestID?: string;
  ref?: Ref<TextFieldHandle>;
};

/** What a TextField's ref points at (the input), e.g. to move focus to it on Return. */
export type TextFieldHandle = ComponentRef<typeof TextInput>;

/** Labelled input. The label is visible and is also the input's accessibility label. */
export function TextField({ label, hint, testID, style, onFocus, onBlur, error, errorText, password = false, eyeTestID, ref, ...rest }: TextFieldProps) {
  const { text, device, radius, space, caret } = useTheme();
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  const reveal = useRevealOnFocus();
  const wrapRef = useRef<HostInstance>(null);
  return (
    <View ref={wrapRef} style={{ gap: space[2] }}>
      <Text style={text('sectionHeading')}>{label}</Text>
      <View style={styles.inputRow}>
      <TextInput
        selectionColor={caret}
        {...selectionProps}
        {...rest}
        ref={ref}
        secureTextEntry={password ? !shown : rest.secureTextEntry}
        testID={testID}
        accessibilityLabel={label}
        accessibilityHint={error ? errorTextContent(error, errorText) : hint}
        aria-invalid={error ? true : undefined}
        placeholderTextColor={palette.text2}
        onFocus={(e) => {
          setFocused(true);
          reveal(wrapRef);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[
          text('body'),
          styles.input,
          {
            minHeight: buttonMinHeight[device],
            borderRadius: radius.input,
            paddingHorizontal: space[3.5],
            paddingVertical: space[3],
          },
          focused && styles.focused,
          error ? styles.invalid : null,
          password ? { paddingRight: tapTarget.min + space[1] } : null,
          style,
        ]}
      />
      {password ? (
        <Pressable
          testID={eyeTestID ?? `${testID}-eye`}
          onPress={() => setShown((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={shown ? 'Hide password' : 'Show password'}
          hitSlop={4}
          style={({ pressed }) => [styles.eye, pressed && { opacity: pressedOpacity }]}
        >
          <EyeIcon off={shown} />
        </Pressable>
      ) : null}
      </View>
      {error ? <FieldError code={error} text={errorText} testID={`${testID}-error`} /> : null}
      {hint ? <Text style={text('caption')}>{hint}</Text> : null}
    </View>
  );
}

/** The error under a field: ⚠ and the message in the danger colour, counted like every shown error. */
function FieldError({ code, text: copy, testID }: { code: ErrorCode; text?: string | undefined; testID: string }) {
  const { text, space } = useTheme();
  const message = errorTextContent(code, copy);
  useEffect(() => {
    reportErrorShown(code);
    // Say the new error out loud on both platforms (VoiceOver has no live regions; TalkBack does not read a live region
    // that appears with its text already in it, so the row has none: it would read twice when it did).
    AccessibilityInfo.announceForAccessibility(message);
  }, [code, message]);
  return (
    <View testID={testID} style={[styles.errorRow, { gap: space[1] }]}>
      <Text style={[text('sectionHeading'), styles.fieldError]} accessibilityElementsHidden importantForAccessibility="no">
        ⚠
      </Text>
      <Text style={[text('sectionHeading'), styles.fieldError, styles.errorText]}>{message}</Text>
    </View>
  );
}

/** An eye (show the password), or a crossed-out eye (hide it). */
function EyeIcon({ off }: { off: boolean }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={palette.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
      <Path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <Circle cx={12} cy={12} r={3} />
      {off ? <Path d="M4 4l16 16" /> : null}
    </Svg>
  );
}

/**
 * Error message: the same red ⚠ + text as a field's own error (Patterns board: one error style), so the ⚠ means colour
 * is never the only signal. `code` (from the shared error
 * list) is sent with error_shown; the text shown is `children` (fixed copy only, never a raw server message) or the
 * code's catalogue message. The only place that may use accessibilityRole="alert" (lint enforces it).
 */
export function ErrorText({ code, children, testID, icon }: { code: ErrorCode; children?: string | undefined; testID?: string; icon?: ReactNode }) {
  const { text, space } = useTheme();
  const shown = errorTextContent(code, children);
  // Count the error (never its text) and say it out loud each time a new message shows (as FieldError does: VoiceOver
  // has no live regions, so the alert role alone is not read when the error appears).
  useEffect(() => {
    reportErrorShown(code);
    AccessibilityInfo.announceForAccessibility(shown);
  }, [code, shown]);
  return (
    <View testID={testID} accessibilityRole="alert" style={[styles.errorRow, { gap: space[1] }, icon ? styles.errorBox : null]}>
      {icon ?? (
        <Text style={[text('sectionHeading'), styles.fieldError]} accessibilityElementsHidden importantForAccessibility="no">
          ⚠
        </Text>
      )}
      <Text style={[text('sectionHeading'), styles.fieldError, styles.errorText]}>{shown}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // TH7: fields sit on the card colour with the line outline (≥ 3:1); the text colour outline while typing.
  input: { backgroundColor: inputFill, borderWidth: 1.5, borderColor: palette.line, color: palette.text },
  focused: { borderColor: palette.text },
  invalid: { borderColor: palette.error },
  inputRow: { justifyContent: 'center' },
  eye: { position: 'absolute', right: 2, width: tapTarget.min, height: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  fieldError: { color: palette.error, fontSize: 14 },
  errorRow: { flexDirection: 'row', alignItems: 'flex-start' },
  errorText: { flex: 1 },
  // With its own icon, the message sits in a box on the error tint (sharing a recipe, drawings 32, 37, 38).
  errorBox: { alignItems: 'center', borderRadius: 12, padding: 10, backgroundColor: palette.errorBg },
});
