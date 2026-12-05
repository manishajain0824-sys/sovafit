import type { KeyboardTypeOptions } from 'react-native';

/**
 * The keyboard for a typed number. iPhone (and Android): the number pad. iPad: the full docked keyboard on its numbers
 * page ("numbers-and-punctuation"), never the small floating number pad iPadOS shows for "decimal-pad"/"number-pad"
 * (head coach, 5 Dec 2026: "a weird keyboard pops up"). The typed text is still checked as a number where it is read
 * (parseMetricInput and friends take "80,5" and "80.5").
 */
export function numericKeyboard(kind: 'decimal' | 'whole', isPad: boolean): KeyboardTypeOptions {
  if (isPad) return 'numbers-and-punctuation';
  return kind === 'decimal' ? 'decimal-pad' : 'number-pad';
}
