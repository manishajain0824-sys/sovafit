'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ErrorCode } from '@caltracker/shared';
import { Button, ErrorText, TextField } from '@/components/ui';
import { SignOutForm } from '@/components/sign-out/sign-out-form';
import { clearDeviceCopies } from '@/lib/device-copies';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { redeemRecoveryCode, verifyCode } from '../actions';
import styles from '../security.module.css';
import { codeToSend, digitsOnly, withoutCodeParam } from './verify-code';

type Kind = 'code' | 'passkey' | 'recovery';

const withNext = (path: string, next: string) => (next === '/home' ? path : `${path}${path.includes('?') ? '&' : '?'}next=${encodeURIComponent(next)}`);

/**
 * SEC1 code step. Full page loads after success, so the proxy and layout see the new cookies straight away.
 *
 * Before React has taken over the page the submit button is natively disabled: a plain browser submit would skip the
 * handler (the code never reaches Supabase). The form also posts (never GET) as a fallback, so the code can't land in
 * the address, the history or a Referer; a POST here just shows the page again. `data-hydrated` marks the form as ready.
 */
export function VerifyForm({ kind, next, hasTotp, hasPasskey, userId }: { kind: Kind; next: string; userId: string; hasTotp: boolean; hasPasskey: boolean }) {
  const [codeState, setCode] = useState('');
  const [trust, setTrust] = useState(true);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, setPending] = useState(false);
  const [ready, setReady] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const field = kind === 'recovery' ? 'recovery' : 'code';

  useEffect(() => {
    // A code left in the address (a submit from before this fix, or before the script loaded) goes, keeping the rest.
    const clean = withoutCodeParam(window.location.href);
    if (clean) window.history.replaceState(window.history.state, '', clean);
    // Typed (or the box changed) before React took over: the page shows it, state doesn't have it yet. Set in the same
    // render as `ready`, so React doesn't put its stale values back into the field and the box.
    const typed = formRef.current?.elements.namedItem(field);
    if (typed instanceof HTMLInputElement && typed.value) setCode(kind === 'code' ? digitsOnly(typed.value) : typed.value);
    const box = formRef.current?.elements.namedItem('trust');
    if (box instanceof HTMLInputElement) setTrust(box.checked);
    setReady(true);
  }, [field, kind]);

  async function run(work: () => Promise<string | null>) {
    setPending(true);
    setError(null);
    try {
      const to = await work();
      if (to) window.location.assign(to);
      else setPending(false);
    } catch {
      setError('server_error');
      setPending(false);
    }
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = e.currentTarget.elements.namedItem(field);
    const code = codeToSend(field, input instanceof HTMLInputElement ? input.value : null, codeState);
    // The box as shown (it may have been changed before React took over the page).
    const box = e.currentTarget.elements.namedItem('trust');
    const trusted = box instanceof HTMLInputElement ? box.checked : trust;
    if (!code) return;
    void run(async () => {
      if (kind === 'recovery') {
        const r = await redeemRecoveryCode({ code });
        if (!r.ok) {
          setError(r.code);
          return null;
        }
        return withNext('/security/setup', next);
      }
      const r = await verifyCode({ code, trust: trusted, next });
      if (!r.ok) {
        // The server ended this sign-in, and nobody was asked about unsent work.
        if (r.code === 'two_step_method_removed') clearDeviceCopies(userId, { keepUnsentWork: true });
        setError(r.code);
        setCode('');
        return null;
      }
      return r.next;
    });
  }

  function passkey() {
    void run(async () => {
      const { error: err } = await createBrowserSupabase().auth.signInWithPasskey();
      if (err) {
        setError('sign_in_passkey_failed');
        return null;
      }
      return withNext('/security/check', next);
    });
  }

  return (
    <div className={styles.form}>
      {kind === 'passkey' ? (
        <Button type="button" onClick={passkey} pending={pending} className={styles.full}>
          {pending ? 'Waiting for passkey…' : 'Sign in with passkey'}
        </Button>
      ) : (
        <form ref={formRef} className={styles.form} method="post" onSubmit={onSubmit} data-hydrated={ready ? '' : undefined}>
          {kind === 'code' ? (
            <>
              <TextField
                label="6-digit code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                autoFocus
                className={styles.codeInput}
                value={codeState}
                onChange={(e) => setCode(digitsOnly(e.target.value))}
              />
              <label className={styles.checkRow}>
                <input type="checkbox" name="trust" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
                Trust this device for 30 days
              </label>
            </>
          ) : (
            <TextField
              label="Recovery code"
              name="recovery"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              autoFocus
              hint="Like k7f2-9xqm. You set up a new way to sign in next."
              value={codeState}
              onChange={(e) => setCode(e.target.value)}
            />
          )}
          {error ? <ErrorText code={error} /> : null}
          <Button type="submit" pending={pending} disabled={!ready} nativeDisabled={!ready} className={styles.full}>
            {pending ? 'Checking…' : kind === 'code' ? 'Verify' : 'Continue'}
          </Button>
        </form>
      )}
      {kind === 'passkey' && error ? <ErrorText code={error} /> : null}
      <div className={styles.links}>
        {kind !== 'recovery' ? (
          <a className={styles.link} href={withNext('/security/verify?mode=recovery', next)}>Use a recovery code</a>
        ) : (
          <a className={styles.link} href={withNext('/security/verify', next)}>
            {hasTotp ? 'Use your authenticator app' : hasPasskey ? 'Use your passkey' : 'Back'}
          </a>
        )}
        {kind === 'code' && hasPasskey ? (
          <button type="button" className={styles.link} onClick={passkey} disabled={pending}>Use your passkey instead</button>
        ) : null}
        {/* Back = this sign-in ends, so someone else can't pick it up on a shared computer. */}
        <SignOutForm userId={userId}>
          <button type="submit" className={styles.link}>Back</button>
        </SignOutForm>
      </div>
    </div>
  );
}
