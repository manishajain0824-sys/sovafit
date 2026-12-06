import { describe, expect, it } from 'vitest';
import { numericInputProps, numericKeyboard } from './numeric-keyboard';

describe('numericKeyboard', () => {
  it('iPhone keeps the number pads', () => {
    expect(numericKeyboard('decimal', false)).toBe('decimal-pad');
    expect(numericKeyboard('whole', false)).toBe('number-pad');
  });
  it('iPad gets the docked full keyboard on its numbers page, never the floating pad', () => {
    expect(numericKeyboard('decimal', true)).toBe('numbers-and-punctuation');
    expect(numericKeyboard('whole', true)).toBe('numbers-and-punctuation');
  });
  it('turns word suggestions, autocorrect and autofill off', () => {
    expect(numericInputProps('decimal', true)).toEqual({ keyboardType: 'numbers-and-punctuation', autoCorrect: false, spellCheck: false, autoComplete: 'off' });
    expect(numericInputProps('decimal', false).keyboardType).toBe('decimal-pad');
  });
});
