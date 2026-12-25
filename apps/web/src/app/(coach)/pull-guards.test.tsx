// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await -- act() takes an async callback */
import { act, forwardRef, useImperativeHandle, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyForm, type FormQuestion } from '@caltracker/shared';

// A pop-up that a pull down can now close must ask first whenever closing would lose something (review of 25 Dec).
// AdaptiveDialog is replaced by a stand-in that records the props the screen gives it.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Seen = { discardKeepLabel?: string | undefined; discardCloseLabel?: string | undefined; dirty?: boolean | undefined; busy?: boolean | undefined; discardTitle?: string | undefined; discardText?: string | undefined };
const seen: { last: Seen } = { last: {} };

vi.mock('@/components/ui', () => ({
  AdaptiveDialog: forwardRef<{ close: () => Promise<void>; requestClose: () => void }, Seen & { children: ReactNode; footer?: ReactNode }>(
    function Dialog({ children, footer, ...rest }, ref) {
      seen.last = { dirty: rest.dirty, busy: rest.busy, discardTitle: rest.discardTitle, discardKeepLabel: rest.discardKeepLabel, discardCloseLabel: rest.discardCloseLabel, discardText: rest.discardText };
      useImperativeHandle(ref, () => ({ close: async () => {}, requestClose: () => {} }));
      return (
        <div role="dialog">
          {children}
          {footer}
        </div>
      );
    },
  ),
  Button: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>{children}</button>
  ),
  Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ErrorText: () => <p>error</p>,
  PageHeader: () => null,
  PhoneActionBar: () => null,
  SearchBox: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <input aria-label="Find a client" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
  TextField: ({ label, value, onChange }: { label: string; value: string; onChange: (e: { target: { value: string } }) => void }) => (
    <input aria-label={label} value={value} onChange={onChange} />
  ),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/app/security/actions', () => ({ checkFreshProof: vi.fn(), createRecoveryCodes: vi.fn(async () => ({ ok: true, codes: ['AAAA-1111', 'BBBB-2222'] })), stepUpCode: vi.fn() }));
vi.mock('@/app/security/authenticator-enrol', () => ({
  AuthenticatorEnrol: ({ onPending }: { onPending?: (p: boolean) => void }) => <button type="button" onClick={() => onPending?.(true)}>verify</button>,
}));
vi.mock('@/app/security/passkey-client', () => ({ addPasskey: vi.fn() }));
vi.mock('@/app/security/recovery-codes-panel', () => ({ RecoveryCodesPanel: () => <p>codes</p> }));
vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: vi.fn() }));
vi.mock('./profile/security-actions', () => ({ removePasskey: vi.fn(), signOutEverywhere: vi.fn(), turnOffAuthenticator: vi.fn() }));
vi.mock('./profile/security-card.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock('./assessments/forms/actions', () => ({ createForm: vi.fn(), deleteForm: vi.fn(), saveForm: vi.fn() }));
vi.mock('./assessments/forms/filled/actions', () => ({ startFilledForm: vi.fn() }));
vi.mock('@/components/forms/client-pick', () => ({ ClientPick: () => null }));
vi.mock('@/components/forms/forms.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));

const { QuestionDialog } = await import('./assessments/forms/[id]/question-dialog');
const { NewCodes, AuthenticatorOn } = await import('./profile/security-card');
const { FillInDialog } = await import('@/components/forms/fill-in-dialog');

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  seen.last = {};
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function typeInto(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = Object.getPrototypeOf(input) as object;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
const click = async (el: Element | null | undefined) => {
  await act(async () => { (el as HTMLElement).click(); });
};

describe('New question', () => {
  const Q: FormQuestion = { id: 'new1', title: '', type: 'text', required: false };
  it('asks before a pull down closes a new question that was typed in; an untouched one just closes', async () => {
    await act(async () => {
      root.render(<QuestionDialog doc={emptyForm()} sectionTitle="S" question={Q} isNew onSave={() => {}} onClose={() => {}} />);
    });
    expect(seen.last.dirty).toBe(false);
    const title = host.querySelector<HTMLInputElement | HTMLTextAreaElement>('input[type="text"], textarea')!;
    await act(async () => { typeInto(title, 'How is your sleep?'); });
    expect(seen.last.dirty).toBe(true);
  });
});

describe('New recovery codes', () => {
  it('has its own question once the codes are on screen', async () => {
    await act(async () => { root.render(<NewCodes email="a@b.c" onClose={() => {}} onDone={() => {}} />); });
    expect(seen.last.dirty).toBe(false);
    await click([...host.querySelectorAll('button')].find((b) => b.textContent === 'Make new codes'));
    expect(seen.last.dirty).toBe(true);
    expect(seen.last.discardTitle).toBe('Close without saving your codes?');
    expect([seen.last.discardKeepLabel, seen.last.discardCloseLabel]).toEqual(['Go back', 'Close anyway']);
    expect(seen.last.discardText).toBe("They're shown only once, and your old codes no longer work.");
  });
});

describe('Authenticator app', () => {
  it('cannot be closed while the code is being checked', async () => {
    await act(async () => { root.render(<AuthenticatorOn onClose={() => {}} onDone={() => {}} />); });
    expect(seen.last.busy).toBeFalsy();
    await click(host.querySelector('button'));
    expect(seen.last.busy).toBe(true);
  });
});

describe('Fill in myself', () => {
  it('does not ask for text typed in the search box (that is not work)', async () => {
    await act(async () => {
      root.render(<FillInDialog forms={[{ id: 'f1', name: 'Intake' } as never]} clients={[{ id: 'c1', firstName: 'Dana', lastName: 'K' }]} onClose={() => {}} />);
    });
    expect(seen.last.dirty).toBe(false);
    await act(async () => { typeInto(host.querySelector<HTMLInputElement>('input[aria-label="Find a client"]')!, 'Ana'); });
    expect(seen.last.dirty).toBe(false);
  });
});
