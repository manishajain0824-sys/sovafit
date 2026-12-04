'use client';

import { checkNumber, type NumberCheck } from '@caltracker/shared';
import { TextField, errorFromText } from '@/components/ui';

export type NumberRule = Parameters<typeof checkNumber>[1];

/**
 * A number box for a calculator: decimal keypad on phones, the allowed range in its hint, and its inline error (announced
 * by ErrorText's role="alert") once the coach has left the box or `show` is set.
 */
export function NumberBox({
  label,
  hint,
  value,
  onChange,
  rule,
  show,
  onBlur,
  name,
}: {
  label: string;
  hint?: string | undefined;
  value: string;
  onChange: (v: string) => void;
  rule: NumberRule;
  show: boolean;
  onBlur: () => void;
  name: string;
}) {
  const check = checkNumber(value, rule);
  const error = show && !check.ok ? errorFromText(check.error, 'calc_value_invalid') : undefined;
  return (
    <TextField
      label={label}
      name={name}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      enterKeyHint="next"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      error={error}
      {...(hint ? { hint } : {})}
      data-calc-field={name}
    />
  );
}

/** The value of a check, or null when it failed or is blank. */
export const valueOf = (c: NumberCheck): number | null => (c.ok ? c.value : null);

/** "17.9" (one decimal, trailing .0 kept so numbers line up). */
export const oneDecimal = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
