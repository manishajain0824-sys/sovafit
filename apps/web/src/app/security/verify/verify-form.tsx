'use client';

import { useState, type FormEvent } from 'react';
import type { ErrorCode } from '@caltracker/shared';
import { Button, ErrorText, TextField } from '@/components/ui';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { redeemRecoveryCode, verifyCode } from '../actions';
import styles from '../security.module.css';

type Kind = 'code' | 'passkey' | 'recovery';

const withNext = (path: string, next: string) => (next === '/home' ? path : `${path}${path.includes('?') ? '&' : '?'}next=${encodeURIComponent(next)}`);

/** SEC1 code step. Full page loads after success, so the proxy and layout see the new cookies straight away. */
export function VerifyForm({ kind, next, hasTotp, hasPasskey }: { kind: Kind; next: string; hasTotp: boolean; hasPasskey: boolean }) {
  const [code, setCode] = useState('');
  const [trust, setTrust] = useState(true);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, setPending] = useState(false);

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

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      if (kind === 'recovery') {
        const r = await redeemRecoveryCode({ code });
        if (!r.ok) {
          setError(r.code);
          return null;
        }
        return withNext('/security/setup', next);
      }
      const r = await verifyCode({ code, trust, next });
      if (!r.ok) {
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
        <form className={styles.form} onSubmit={onSubmit}>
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
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
              <label className={styles.checkRow}>
                <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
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
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          )}
          {error ? <ErrorText code={error} /> : null}
          <Button type="submit" pending={pending} className={styles.full}>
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
        <form action="/auth/sign-out" method="post">
          <button type="submit" className={styles.link}>Back</button>
        </form>
      </div>
    </div>
  );
}
