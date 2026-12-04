'use client';

import { checkNumber, type NumberCheck } from '@caltracker/shared';
import { TextField, errorFromText, useDebounced } from '@/components/ui';
import styles from './calculators.module.css';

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

/** A native select in the same rounded pill as the Client picker, with the same chevron. */
export function PillSelect({
  label,
  value,
  onChange,
  options,
  name,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly { value: string; label: string }[];
  name: string;
}) {
  return (
    <label className={styles.pillField}>
      <span className={styles.pillLabel} data-ph-safe="">
        {label}
      </span>
      <span className={styles.pillBox}>
        <select name={name} value={value} onChange={(e) => onChange(e.target.value)} className={styles.pillSelect} data-ph-safe="">
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <span className={styles.pillChevron} aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </span>
      </span>
    </label>
  );
}

/**
 * The screen-reader line for a result: only the value and category, said once the coach stops typing (not the whole
 * card on every keystroke). The card itself is not a live region.
 */
export function Announce({ text }: { text: string }) {
  const settled = useDebounced(text, 800);
  return (
    <p className={styles.srOnly} aria-live="polite" aria-atomic="true">
      {settled}
    </p>
  );
}

/** "age", "age and thigh", "age, chest and thigh". */
export function listNames(names: readonly string[]): string {
  const lower = names.map((n) => n.charAt(0).toLowerCase() + n.slice(1));
  if (lower.length <= 1) return lower.join('');
  return `${lower.slice(0, -1).join(', ')} and ${lower[lower.length - 1]}`;
}

/** The result card's line when there is no result: blank boxes, or boxes to fix (named). */
export function waitingLine(invalid: readonly string[], fillText: string): string {
  return invalid.length > 0 ? `Fix the highlighted fields to see the result: ${listNames(invalid)}.` : fillText;
}
