/**
 * How a Button looks and behaves from its flags (audit D3, UI rules §4.3: pending = busy + spinner, not a different
 * colour). Busy keeps the button's own fill and shows a spinner; only a disabled, not-busy button turns muted grey.
 * A pill on a workout photo keeps its own look and fades when disabled.
 */
export function buttonState({ disabled, busy, photoPill }: { disabled: boolean; busy: boolean; photoPill: boolean }) {
  const off = disabled && !busy;
  return {
    interactive: !disabled && !busy,
    muted: off && !photoPill,
    faded: off && photoPill,
    spinner: busy,
  };
}

/**
 * "Soft" disabled (UI rules 4.2): the button looks like its normal self at 50%, stays focusable and announces itself as
 * disabled, but a tap does nothing except say why. Only when it is not already disabled or busy (those win).
 */
export function softDisabled({ ariaDisabled, disabled, busy }: { ariaDisabled: boolean; disabled: boolean; busy: boolean }) {
  const soft = ariaDisabled && !disabled && !busy;
  return { soft, reportsDisabled: soft || disabled || busy, tapActs: !soft };
}
