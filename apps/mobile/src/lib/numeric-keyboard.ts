import type { KeyboardTypeOptions } from 'react-native';

/**
 * The keyboard for a typed number. iPhone (and Android): the number pad. iPad: the full docked keyboard on its numbers
 * page ("numbers-and-punctuation"), never the small floating number pad iPadOS shows for "decimal-pad"/"number-pad"
 * (head coach, 5 Dec 2026: "a weird keyboard pops up"). The typed text is still checked as a number where it is read
 * (typedNumberText in @caltracker/shared: "80,5" is a decimal comma, "1,200" groups thousands).
 */
export function numericKeyboard(kind: 'decimal' | 'whole', isPad: boolean): KeyboardTypeOptions {
  if (isPad) return 'numbers-and-punctuation';
  return kind === 'decimal' ? 'decimal-pad' : 'number-pad';
}

/**
 * Everything a number box sets on its TextInput: the keyboard, and no word suggestions, autocorrect or autofill (the
 * iPad's full keyboard otherwise shows "I / The / I'm" above the keys, and a tap puts words into a number; PR #211
 * design review).
 */
export function numericInputProps(kind: 'decimal' | 'whole', isPad: boolean) {
  return { keyboardType: numericKeyboard(kind, isPad), autoCorrect: false, spellCheck: false, autoComplete: 'off' as const };
}
