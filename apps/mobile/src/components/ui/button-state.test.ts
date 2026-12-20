import { describe, expect, it } from 'vitest';
import { buttonState, softDisabled } from './button-state';

describe('button state (audit D3: a busy button keeps its fill and shows a spinner)', () => {
  it('idle: takes taps, looks normal, no spinner', () => {
    expect(buttonState({ disabled: false, busy: false, photoPill: false })).toEqual({ interactive: true, muted: false, faded: false, spinner: false });
  });
  it('busy: no taps, keeps its own fill (not the grey disabled look), shows a spinner', () => {
    expect(buttonState({ disabled: false, busy: true, photoPill: false })).toEqual({ interactive: false, muted: false, faded: false, spinner: true });
  });
  it('busy wins over disabled (Confirm picks passes both while saving): still the fill and a spinner', () => {
    expect(buttonState({ disabled: true, busy: true, photoPill: false })).toEqual({ interactive: false, muted: false, faded: false, spinner: true });
  });
  it('disabled (not busy): the muted grey look, no spinner', () => {
    expect(buttonState({ disabled: true, busy: false, photoPill: false })).toEqual({ interactive: false, muted: true, faded: false, spinner: false });
  });
  it('a pill on a photo keeps its look: fades when disabled, spinner when busy', () => {
    expect(buttonState({ disabled: true, busy: false, photoPill: true })).toEqual({ interactive: false, muted: false, faded: true, spinner: false });
    expect(buttonState({ disabled: false, busy: true, photoPill: true })).toEqual({ interactive: false, muted: false, faded: false, spinner: true });
  });
});

describe('soft disabled (UI rules 4.2: 50%, focusable, reports disabled, a tap does nothing)', () => {
  it('soft: reports disabled to VoiceOver and swallows the tap', () => {
    expect(softDisabled({ ariaDisabled: true, disabled: false, busy: false })).toEqual({ soft: true, reportsDisabled: true, tapActs: false });
  });
  it('not soft: a normal button reports enabled and acts', () => {
    expect(softDisabled({ ariaDisabled: false, disabled: false, busy: false })).toEqual({ soft: false, reportsDisabled: false, tapActs: true });
  });
  it('hard disabled or busy wins over soft', () => {
    expect(softDisabled({ ariaDisabled: true, disabled: true, busy: false })).toEqual({ soft: false, reportsDisabled: true, tapActs: true });
    expect(softDisabled({ ariaDisabled: true, disabled: false, busy: true }).soft).toBe(false);
  });
});
