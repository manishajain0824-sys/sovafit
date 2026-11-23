'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState, useTransition, type FormEvent } from 'react';
import type { ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, Card, ErrorText, TextField, type AdaptiveDialogHandle } from '@/components/ui';
import { createRecoveryCodes } from '@/app/security/actions';
import { AuthenticatorEnrol } from '@/app/security/authenticator-enrol';
import { addPasskey, stepUpWithCode } from '@/app/security/passkey-client';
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
  | { kind: 'everywhere' }
  | { kind: 'stepUp' };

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
export function SecurityCard({ data }: { data: SecurityCardData }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [adding, setAdding] = useState(false);
  const headingId = useId();

  async function add() {
    setAdding(true);
    setError(null);
    try {
      const r = await addPasskey();
      if (r.ok) router.refresh();
      else if (r.needsCode) setDialog({ kind: 'stepUp' });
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
          onClick={() => setDialog({ kind: data.authenticator ? 'authOff' : 'authOn' })}
        >
          <span className={styles.knob} />
        </button>
      </div>

      <div className={styles.row}>
        <span className={styles.text}>
          <span className={styles.name}>Recovery codes</span>
          <span className={styles.sub}>{data.codesLeft} of 10 left</span>
        </span>
        <Button variant="secondary" size="compact" onClick={() => setDialog({ kind: 'codes' })}>New codes</Button>
      </div>

      <div className={`${styles.row} ${styles.rowWrap}`}>
        <span className={styles.text}>
          <span className={styles.name}>Trusted devices</span>
          <span className={styles.sub}>{data.trustedDevices} · for 30 days</span>
        </span>
        <Button variant="secondary" size="compact" onClick={() => setDialog({ kind: 'everywhere' })}>Sign out everywhere</Button>
      </div>

      {dialog?.kind === 'remove' ? (
        <Confirm
          historyId="remove-passkey"
          title={`Remove ${dialog.name}?`}
          body="This passkey stops working for CalTracker. You can add it again later."
          confirmLabel="Remove"
          onConfirm={() => removePasskey(dialog.id)}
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
          onClose={close}
          onDone={() => router.refresh()}
        />
      ) : null}
      {dialog?.kind === 'everywhere' ? (
        <Confirm
          historyId="sign-out-everywhere"
          title="Sign out everywhere?"
          body="Every browser and app signed in to your account is signed out, and trusted devices ask for a code again. That includes this one."
          confirmLabel="Sign out everywhere"
          onConfirm={async () => {
            await signOutEverywhere();
            return { ok: true };
          }}
          onClose={close}
          onDone={() => undefined}
        />
      ) : null}
      {dialog?.kind === 'authOn' ? <AuthenticatorOn onClose={close} onDone={() => router.refresh()} /> : null}
      {dialog?.kind === 'codes' ? <NewCodes email={data.email} onClose={close} onDone={() => router.refresh()} /> : null}
      {dialog?.kind === 'stepUp' ? <StepUp onClose={close} onDone={() => void add()} /> : null}
    </Card>
  );
}

function Confirm({ historyId, title, body, confirmLabel, onConfirm, onClose, onDone }: {
  historyId: string; title: string; body: string; confirmLabel: string;
  onConfirm: () => Promise<SecurityOutcome>; onClose: () => void; onDone: () => void;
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
      <p id={bodyId} className={styles.dialogBody}>{body}</p>
      {error ? <ErrorText code={error} /> : null}
    </AdaptiveDialog>
  );
}

/** Authenticator app on: the same QR + code steps as the set-up, in the one pop-up. */
function AuthenticatorOn({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  async function finished() {
    await ref.current?.close();
    onDone();
  }
  return (
    <AdaptiveDialog ref={ref} historyId="authenticator-on" title="Authenticator app" titleSafe onClose={onClose}>
      <AuthenticatorEnrol onDone={() => void finished()} />
    </AdaptiveDialog>
  );
}

/** "New codes" (SEC3 note 3): asks first, then the new codes replace the old ones and show like the set-up's. */
function NewCodes({ email, onClose, onDone }: { email: string; onClose: () => void; onDone: () => void }) {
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

/** Supabase wants the 6-digit code before a passkey is added while the authenticator app is on. */
function StepUp({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const ok = await stepUpWithCode(code).catch(() => false);
    setPending(false);
    if (!ok) return setError('two_step_code_wrong');
    await ref.current?.close();
    onDone();
  }
  return (
    <AdaptiveDialog ref={ref} historyId="passkey-code" title="Enter your code" titleSafe busy={pending} onClose={onClose}>
      <form className={styles.dialogForm} onSubmit={(e) => void submit(e)}>
        <p className={styles.dialogBody}>To add a passkey, enter the 6-digit code from your authenticator app.</p>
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
