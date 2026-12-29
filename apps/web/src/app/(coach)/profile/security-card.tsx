'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState, useTransition, type FormEvent } from 'react';
import type { ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, Card, ErrorText, TextField, type AdaptiveDialogHandle } from '@/components/ui';
import { checkFreshProof, createRecoveryCodes, stepUpCode } from '@/app/security/actions';
import { AuthenticatorEnrol } from '@/app/security/authenticator-enrol';
import { addPasskey } from '@/app/security/passkey-client';
import { UNSENT_LINE } from '@/components/sign-out/sign-out-question';
import { unsentWork, type Unsent } from '@/lib/device-copies';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { RecoveryCodesPanel } from '@/app/security/recovery-codes-panel';
import { removePasskey, signOutEverywhere, turnOffAuthenticator, type SecurityOutcome } from './security-actions';
import styles from './security-card.module.css';

export type SecurityCardData = {
  email: string;
  passkeys: Array<{ id: string; name: string; addedLabel: string }>;
  authenticator: boolean;
  codesLeft: number;
  trustedDevices: number;
};

type Dialog =
  | { kind: 'remove'; id: string; name: string }
  | { kind: 'authOn' }
  | { kind: 'authOff' }
  | { kind: 'codes' }
  | { kind: 'everywhere'; unsent: Unsent }
  | { kind: 'stepUp' }
  /** Changing methods needs a fresh check (a code or passkey in the last 10 minutes); then `after` runs. */
  | { kind: 'fresh'; after: () => void };

const PhoneIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="7" y="3" width="10" height="18" rx="2" />
    <path d="M11 18h2" />
  </svg>
);
const LaptopIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="4" y="5" width="16" height="11" rx="1.5" />
    <path d="M2 19h20" />
  </svg>
);
const isPhone = (name: string) => /iPhone|iPad|Android/.test(name);

/** Profile › Sign-in security (SEC3): passkeys, authenticator app, recovery codes, trusted devices. */
export function SecurityCard({ data, userId }: { data: SecurityCardData; userId: string }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [adding, setAdding] = useState(false);
  const headingId = useId();

  /** Runs `go` now if this session was freshly checked, else after the code (or passkey) step. */
  async function withFresh(go: () => void) {
    setError(null);
    const r = await checkFreshProof().catch((): SecurityOutcome => ({ ok: false, code: 'server_error' }));
    if (r.ok) go();
    else if (r.code === 'two_step_fresh_needed') setDialog({ kind: 'fresh', after: go });
    else setError(r.code);
  }

  async function add() {
    setAdding(true);
    setError(null);
    try {
      const fresh = await checkFreshProof();
      if (!fresh.ok) {
        if (fresh.code === 'two_step_fresh_needed') setDialog({ kind: 'fresh', after: () => void add() });
        else setError(fresh.code);
        return;
      }
      const r = await addPasskey();
      if (r.ok) router.refresh();
      else if (r.needsCode) setDialog({ kind: 'stepUp' });
      else if (r.code === 'two_step_fresh_needed') setDialog({ kind: 'fresh', after: () => void add() });
      else if (!r.cancelled) setError(r.code);
    } catch {
      setError('server_error');
    } finally {
      setAdding(false);
    }
  }

  const close = () => setDialog(null);
  const lastPasskey = data.passkeys.length === 1 && !data.authenticator;

  return (
    <Card className={styles.card} role="region" aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.heading}>Sign-in security</h2>

      <div className={styles.block}>
        <p className={styles.label} data-ph-safe="">Passkeys</p>
        {data.passkeys.length === 0 ? <p className={styles.sub}>None yet. A passkey signs you in with Face ID or Touch ID.</p> : null}
        <ul className={styles.list}>
          {data.passkeys.map((p) => (
            <li key={p.id} className={styles.passkey}>
              <span className={styles.icon}>{isPhone(p.name) ? <PhoneIcon /> : <LaptopIcon />}</span>
              <span className={styles.text}>
                <span className={styles.name}>{p.name}</span>
                <span className={styles.sub}>{p.addedLabel}</span>
              </span>
              <button
                type="button"
                className={styles.textButton}
                aria-label={`Remove ${p.name}`}
                title={lastPasskey ? 'Add another way to sign in first' : undefined}
                disabled={lastPasskey}
                onClick={() => setDialog({ kind: 'remove', id: p.id, name: p.name })}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <Button variant="secondary" className={styles.addButton} onClick={() => void add()} pending={adding}>
          {adding ? 'Waiting for your device…' : '+ Add passkey'}
        </Button>
        {error ? <ErrorText code={error} /> : null}
      </div>

      <div className={styles.row}>
        <span className={styles.text}>
          <span className={styles.name} id={`${headingId}-auth`}>Authenticator app</span>
          <span className={styles.sub}>{data.authenticator ? 'On' : 'Off'}</span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={data.authenticator}
          aria-labelledby={`${headingId}-auth`}
          className={styles.switch}
          disabled={data.authenticator && data.passkeys.length === 0}
          title={data.authenticator && data.passkeys.length === 0 ? 'Add a passkey first: one way to sign in must stay' : undefined}
          onClick={() => (data.authenticator ? setDialog({ kind: 'authOff' }) : void withFresh(() => setDialog({ kind: 'authOn' })))}
        >
          <span className={styles.knob} />
        </button>
      </div>

      <div className={styles.row}>
        <span className={styles.text}>
          <span className={styles.name}>Recovery codes</span>
          <span className={styles.sub}>{data.codesLeft} of 10 left</span>
        </span>
        <Button variant="secondary" size="compact" onClick={() => void withFresh(() => setDialog({ kind: 'codes' }))}>New codes</Button>
      </div>

      <div className={`${styles.row} ${styles.rowWrap}`}>
        <span className={styles.text}>
          <span className={styles.name}>Trusted devices</span>
          <span className={styles.sub}>{data.trustedDevices} · for 30 days</span>
        </span>
        <Button variant="secondary" size="compact" onClick={() => setDialog({ kind: 'everywhere', unsent: unsentWork(userId) })}>Sign out everywhere</Button>
      </div>

      {dialog?.kind === 'remove' ? (
        <Confirm
          historyId="remove-passkey"
          title={`Remove ${dialog.name}?`}
          body="This passkey stops working for Sovafit. You can add it again later."
          confirmLabel="Remove"
          onConfirm={() => removePasskey(dialog.id)}
          onFreshNeeded={() => setDialog({ kind: 'fresh', after: () => setDialog(dialog) })}
          onClose={close}
          onDone={() => router.refresh()}
        />
      ) : null}
      {dialog?.kind === 'authOff' ? (
        <Confirm
          historyId="authenticator-off"
          title="Turn off the authenticator app?"
          body="You'll sign in with your passkey instead. Codes from the app stop working."
          confirmLabel="Turn off"
          onConfirm={turnOffAuthenticator}
          onFreshNeeded={() => setDialog({ kind: 'fresh', after: () => setDialog(dialog) })}
          onClose={close}
          onDone={() => router.refresh()}
        />
      ) : null}
      {dialog?.kind === 'everywhere' ? (
        <Confirm
          historyId="sign-out-everywhere"
          title="Sign out everywhere?"
          body="Every browser and app signed in to your account is signed out, and trusted devices ask for a code again. That includes this one."
          note={dialog.unsent === 'none' ? undefined : UNSENT_LINE[dialog.unsent]}
          confirmLabel="Sign out everywhere"
          onConfirm={async () => {
            await signOutEverywhere(userId);
            return { ok: true };
          }}
          onClose={close}
          onDone={() => undefined}
        />
      ) : null}
      {dialog?.kind === 'authOn' ? <AuthenticatorOn onClose={close} onDone={() => router.refresh()} /> : null}
      {dialog?.kind === 'codes' ? <NewCodes email={data.email} onClose={close} onDone={() => router.refresh()} /> : null}
      {dialog?.kind === 'stepUp' ? <StepUp reason="To add a passkey, enter the 6-digit code from your authenticator app." onClose={close} onDone={() => void add()} /> : null}
      {dialog?.kind === 'fresh' && data.authenticator ? (
        <StepUp
          reason="To change how you sign in, first enter the 6-digit code from your authenticator app."
          onClose={close}
          onDone={() => {
            setDialog(null);
            dialog.after();
          }}
        />
      ) : null}
      {dialog?.kind === 'fresh' && !data.authenticator ? <FreshPasskey onClose={close} /> : null}
    </Card>
  );
}

function Confirm({ historyId, title, body, note, confirmLabel, onConfirm, onFreshNeeded, onClose, onDone }: {
  historyId: string; title: string; body: string; note?: string | undefined; confirmLabel: string;
  onConfirm: () => Promise<SecurityOutcome>; onFreshNeeded?: () => void; onClose: () => void; onDone: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const bodyId = useId();
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, start] = useTransition();
  return (
    <AdaptiveDialog
      ref={ref}
      historyId={historyId}
      role="alertdialog"
      describedBy={bodyId}
      title={title}
      busy={pending}
      stackFooterOnPhone
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>Cancel</Button>
          <Button
            variant="danger"
            pending={pending}
            phSafe
            onClick={() => start(async () => {
              setError(null);
              const r = await onConfirm();
              if (!r.ok && r.code === 'two_step_fresh_needed' && onFreshNeeded) {
                await ref.current?.close();
                return onFreshNeeded();
              }
              if (!r.ok) return setError(r.code);
              await ref.current?.close();
              onDone();
            })}
          >
            {pending ? 'Working…' : confirmLabel}
          </Button>
        </>
      }
    >
      <div id={bodyId} className={styles.dialogBody}>
        <p>{body}</p>
        {note ? <p>{note}</p> : null}
      </div>
      {error ? <ErrorText code={error} /> : null}
    </AdaptiveDialog>
  );
}

/** Authenticator app on: the same QR + code steps as the set-up, in the one pop-up. */
export function AuthenticatorOn({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [verifying, setVerifying] = useState(false);
  async function finished() {
    await ref.current?.close();
    onDone();
  }
  return (
    <AdaptiveDialog ref={ref} historyId="authenticator-on" title="Authenticator app" titleSafe busy={verifying} onClose={onClose}>
      <AuthenticatorEnrol onDone={() => void finished()} onPending={setVerifying} />
    </AdaptiveDialog>
  );
}

/** "New codes" (SEC3 note 3): asks first, then the new codes replace the old ones and show like the set-up's. */
export function NewCodes({ email, onClose, onDone }: { email: string; onClose: () => void; onDone: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, start] = useTransition();
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="new-recovery-codes"
      title={codes ? 'Recovery codes' : 'Make new recovery codes?'}
      titleSafe
      busy={pending}
      dirty={codes !== null}
      discardTitle="Close without saving your codes?"
      discardKeepLabel="Go back"
      discardCloseLabel="Close anyway"
      discardText="They're shown only once, and your old codes no longer work."
      onClose={() => {
        if (codes) onDone();
        onClose();
      }}
      footer={
        codes ? undefined : (
          <>
            <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>Cancel</Button>
            <Button
              pending={pending}
              phSafe
              onClick={() => start(async () => {
                const r = await createRecoveryCodes();
                if (r.ok) setCodes(r.codes);
                else setError(r.code);
              })}
            >
              Make new codes
            </Button>
          </>
        )
      }
    >
      {codes ? (
        <RecoveryCodesPanel codes={codes} email={email} onSaved={() => void ref.current?.close()} />
      ) : (
        <>
          <p className={styles.dialogBody}>Your old codes stop working. Each new code works once; keep them somewhere safe.</p>
          {error ? <ErrorText code={error} /> : null}
        </>
      )}
    </AdaptiveDialog>
  );
}

/**
 * The 6-digit code: before a passkey is added while the authenticator app is on (Supabase wants AAL2), and before a
 * sign-in method is removed. Checked on the server, with the code step's lock-out.
 */
function StepUp({ reason, onClose, onDone }: { reason: string; onClose: () => void; onDone: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const r = await stepUpCode({ code }).catch((): SecurityOutcome => ({ ok: false, code: 'server_error' }));
    setPending(false);
    if (!r.ok) {
      setCode('');
      return setError(r.code);
    }
    await ref.current?.close();
    onDone();
  }
  return (
    <AdaptiveDialog ref={ref} historyId="passkey-code" title="Enter your code" titleSafe busy={pending} onClose={onClose}>
      <form className={styles.dialogForm} onSubmit={(e) => void submit(e)}>
        <p className={styles.dialogBody}>{reason}</p>
        <TextField
          label="6-digit code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          required
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
        {error ? <ErrorText code={error} /> : null}
        <Button type="submit" pending={pending}>Continue</Button>
      </form>
    </AdaptiveDialog>
  );
}

/**
 * A passkey-only coach proves it's them again before removing a passkey: a new passkey sign-in, then the usual method
 * check, back to Profile.
 */
function FreshPasskey({ onClose }: { onClose: () => void }) {
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, setPending] = useState(false);
  async function go() {
    setPending(true);
    setError(null);
    const { error: err } = await createBrowserSupabase().auth.signInWithPasskey().catch(() => ({ error: new Error('passkey') }));
    if (err) {
      setPending(false);
      return setError('sign_in_passkey_failed');
    }
    window.location.assign('/security/check?next=%2Fprofile');
  }
  return (
    <AdaptiveDialog historyId="fresh-passkey" title="Confirm it's you" titleSafe busy={pending} onClose={onClose}>
      <div className={styles.dialogForm}>
        <p className={styles.dialogBody}>To change how you sign in, first use your passkey again. Then try once more.</p>
        {error ? <ErrorText code={error} /> : null}
        <Button onClick={() => void go()} pending={pending}>{pending ? 'Waiting for passkey…' : 'Use your passkey'}</Button>
      </div>
    </AdaptiveDialog>
  );
}
