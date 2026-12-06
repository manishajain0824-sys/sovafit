import { describe, expect, it } from 'vitest';
import { clockTyping } from '@caltracker/shared';
import { readTyped } from './log-flow-model';
import { setKeyboardProps } from './set-keyboard';

const FIELDS = ['weight', 'reps', 'duration', 'distance', 'incline', 'level'] as const;

describe('setKeyboardProps', () => {
  it('iPhone and Android: exactly the number pads the set table used before', () => {
    expect(Object.fromEntries(FIELDS.map((f) => [f, setKeyboardProps(f, false)]))).toEqual({
      weight: { keyboardType: 'decimal-pad' },
      reps: { keyboardType: 'number-pad' },
      duration: { keyboardType: 'number-pad' },
      distance: { keyboardType: 'decimal-pad' },
      incline: { keyboardType: 'decimal-pad' },
      level: { keyboardType: 'number-pad' },
    });
  });

  it('iPad: every field gets the docked numbers keyboard with no suggestions, and return closes it', () => {
    for (const f of FIELDS) {
      expect(setKeyboardProps(f, true), f).toEqual({
        keyboardType: 'numbers-and-punctuation',
        autoCorrect: false,
        spellCheck: false,
        autoComplete: 'off',
        returnKeyType: 'done',
        submitBehavior: 'blurAndSubmit',
      });
    }
  });
});

describe('typing on the iPad keyboard in a set box', () => {
  const units = { weight: 'kg', distance: 'km' } as const;
  it('a comma decimal saves as a decimal', () => {
    expect(readTyped('weight', '80,5', units, false)).toMatchObject({ kind: 'ok' });
  });
  it('minus, letters and e are refused with the field hint, never saved', () => {
    for (const f of ['weight', 'reps', 'distance', 'incline', 'level'] as const) {
      for (const t of ['-5', '5e2', 'abc']) expect(readTyped(f, t, units, false).kind, `${f} ${t}`).toBe('invalid');
    }
  });
  it('an ambiguous "1,250" saves nothing and says both ways to type it', () => {
    expect(readTyped('weight', '1,250', units, false)).toEqual({ kind: 'invalid', message: 'Type 1250 or 1.25' });
    expect(readTyped('weight', '2,000', units, false)).toEqual({ kind: 'invalid', message: 'Type 2000 or 2' });
    expect(readTyped('distance', '1,000', units, false)).toEqual({ kind: 'invalid', message: 'Type 1000 or 1' });
    expect(readTyped('reps', '1,500', units, false)).toEqual({ kind: 'invalid', message: 'Whole reps only' });
    expect(readTyped('weight', '1,25', units, false)).toMatchObject({ kind: 'ok' });
  });
  it('duration keeps digits only and puts the colon in as before, whatever else the keyboard types', () => {
    expect(clockTyping('130')).toBe('1:30');
    expect(clockTyping('1:30')).toBe('1:30');
    expect(clockTyping('1,3a0-')).toBe('1:30');
    expect(clockTyping('e5')).toBe('5');
  });
});
