'use client';

import { TextField } from './ui';

/**
 * The 6-digit code an owner action asks for when the last one is more than 10 minutes old. Checked on the server, with
 * the same lock-out as sign-in. `name="code"` so a confirm dialog's FormData carries it.
 */
export function FreshCodeField({ value, onChange }: { value?: string; onChange?: (code: string) => void }) {
  return (
    <TextField
      label="6-digit code"
      name="code"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]{6}"
      maxLength={6}
      required
      autoFocus
      hint="From your authenticator app, to confirm it's you."
      {...(value !== undefined ? { value, onChange: (e) => onChange?.(e.target.value.replace(/\D/g, '')) } : {})}
    />
  );
}
