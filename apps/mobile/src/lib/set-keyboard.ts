import type { KeyboardTypeOptions } from 'react-native';
import type { StepField } from '@caltracker/shared';
import { numericInputProps } from './numeric-keyboard';

/** iPhone and Android: the number pads the set table has always used. */
const PHONE: Record<StepField, KeyboardTypeOptions> = {
  weight: 'decimal-pad',
  reps: 'number-pad',
  // The number pad (b11 review); the colon goes in by itself as digits are typed (clockTyping).
  duration: 'number-pad',
  distance: 'decimal-pad',
  // Treadmill incline takes a decimal ("2.5"); a machine level is a whole number.
  incline: 'decimal-pad',
  level: 'number-pad',
};

const KIND: Record<StepField, 'decimal' | 'whole'> = {
  weight: 'decimal',
  reps: 'whole',
  duration: 'whole',
  distance: 'decimal',
  incline: 'decimal',
  level: 'whole',
};

/**
 * A set box's keyboard. iPhone/Android: unchanged (no return key type: React Native would add its own Done row above
 * the pad; see KeyboardBar). iPad: the docked numbers keyboard instead of the small floating pad (head coach, 5 Dec
 * 2026; as "Log a metric" in #211), no suggestions, and its return key reads Done and closes the keyboard, saving the
 * box as leaving it does (‹ › on the bar still move between boxes). Extra characters that keyboard can type are read
 * or refused where the box is read (parseActualInput, clockTyping).
 */
export function setKeyboardProps(field: StepField, isPad: boolean) {
  if (!isPad) return { keyboardType: PHONE[field] };
  return { ...numericInputProps(KIND[field], true), returnKeyType: 'done' as const, submitBehavior: 'blurAndSubmit' as const };
}
