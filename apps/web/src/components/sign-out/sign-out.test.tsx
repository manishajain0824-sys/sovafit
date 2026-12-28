// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keep, kept, ME, OTHER, planned } from '@/lib/device-copies-fixtures.test-data';

const openRef = vi.fn<(ref: { current: HTMLDialogElement | null }) => void>();
const signOutEverywhere = vi.fn<(shownTo: string) => Promise<unknown>>();
const verifyCode = vi.fn<() => Promise<unknown>>();
vi.mock('@/lib/open-layer', async (real) => ({ ...(await real<object>()), openRef: (r: { current: HTMLDialogElement | null }) => openRef(r) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: vi.fn() }));
vi.mock('@/app/(coach)/profile/security-actions', () => ({ removePasskey: vi.fn(), turnOffAuthenticator: vi.fn(), signOutEverywhere: (shownTo: string) => signOutEverywhere(shownTo) }));
vi.mock('@/app/security/actions', () => ({ verifyCode: () => verifyCode(), redeemRecoveryCode: vi.fn(), createRecoveryCodes: vi.fn(), confirmCodesSaved: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ auth: { getClaims: () => Promise.resolve({ data: { claims: { sub: ME } } }) } }) }));
vi.mock('@/lib/coach-security/server', () => ({ sessionClaims: (c: { sub: string }) => ({ userId: c.sub }) }));

import NotACoachPage from '@/app/not-a-coach/page';
import { SecurityCard } from '@/app/(coach)/profile/security-card';
import { SignOut } from '@/app/(coach)/profile/sign-out';
import { SetupFlow } from '@/app/security/setup/setup-flow';
import { VerifyForm } from '@/app/security/verify/verify-form';
import { AfterSignOut } from './after-sign-out';
import { UNSENT_LINE } from './sign-out-question';

let host: HTMLDivElement;
let root: Root;
/** What /auth/sign-out would get. jsdom sends no forms, so this is where they end. */
let sent: string[];
const onSubmit = (e: SubmitEvent) => {
  e.preventDefault();
  if (e.target instanceof HTMLFormElement) sent.push(e.target.getAttribute('action') ?? '');
};
const show = async (el: ReactNode) => {
  await act(async () => {
    root.render(el);
    await Promise.resolve();
  });
};
const button = (name: string, at: ParentNode = host) => [...at.querySelectorAll('button')].find((b) => b.textContent === name)!;
const press = async (b: HTMLElement) => {
  await act(async () => {
    b.click();
    await Promise.resolve();
  });
};
const openDialog = () => document.querySelector<HTMLDialogElement>('dialog[open]');

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  sessionStorage.clear();
  sent = [];
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  openRef.mockReset().mockImplementation((r) => r.current?.showModal());
  signOutEverywhere.mockReset().mockResolvedValue({ ok: true });
  verifyCode.mockReset();
  host = document.createElement('div');
  document.body.appendChild(host);
  document.addEventListener('submit', onSubmit);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.removeEventListener('submit', onSubmit);
  vi.restoreAllMocks();
});

const setup = (step: 'email' | 'pick') => <SetupFlow userId={ME} initialStep={step} email="a@b.test" next="/home" recovery={false} />;
const verify = <VerifyForm userId={ME} kind="code" next="/home" hasTotp hasPasskey={false} />;

/** The buttons that ask nothing while everything is saved. */
const DIRECT: [string, () => ReactNode | Promise<ReactNode>, string][] = [
  ['two-step set-up, email', () => setup('email'), 'Sign out'],
  ['two-step set-up, pick', () => setup('pick'), 'Sign out'],
  ['the code step', () => verify, 'Back'],
  ['not a coach', () => NotACoachPage(), 'Sign out'],
];

describe.each(DIRECT)('%s', (_name, page, label) => {
  it('signs out at once when nothing is unsent, and clears the rest', async () => {
    keep(ME);
    localStorage.clear();
    keep(OTHER);
    await show(await page());
    await press(button(label));
    expect(sent).toEqual(['/auth/sign-out']);
    expect(openDialog()).toBeNull();
    expect(kept(ME)).toEqual([]);
    expect(kept(OTHER)).toEqual(['message', 'page', 'planned', 'sets']);
  });

  it('asks first about unsent work, without naming it; staying keeps everything, signing out clears it', async () => {
    keep(ME);
    await show(await page());
    await press(button(label));
    expect(sent).toEqual([]);
    const d = openDialog()!;
    expect(d.textContent).toContain(UNSENT_LINE.some);
    expect(d.textContent).not.toMatch(/Legs|Squat/);
    await press(button('Stay signed in', d));
    expect(sent).toEqual([]);
    expect(kept(ME)).toEqual(['message', 'page', 'planned', 'sets']);
    await press(button(label));
    await press(button('Sign out', openDialog()!));
    expect(sent).toEqual(['/auth/sign-out']);
    expect(kept(ME)).toEqual([]);
  });

  it("the device won't say: asks with may; the window won't open: signs out and keeps the unsent work", async () => {
    keep(ME);
    await show(await page());
    const blocked = vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
      throw new Error('blocked');
    });
    await press(button(label));
    expect(openDialog()!.textContent).toContain(UNSENT_LINE.maybe);
    await press(button('Sign out', openDialog()!));
    expect(sent).toEqual(['/auth/sign-out']);
    blocked.mockRestore();
    act(() => openDialog()!.close());

    openRef.mockImplementation(() => {
      throw new Error('no dialog');
    });
    await press(button(label));
    expect(sent).toEqual(['/auth/sign-out', '/auth/sign-out']);
    expect(kept(ME)).toEqual(['planned', 'sets']);
  });
});

describe('Profile › Sign out', () => {
  it('a double tap, on the button or in the window, opens one window and keeps nothing', async () => {
    keep(ME);
    await show(<SignOut userId={ME} />);
    await press(button('Sign out'));
    await press(button('Sign out'));
    expect(document.querySelectorAll('dialog[open]')).toHaveLength(1);
    await press(button('Sign out', openDialog()!));
    await press(button('Sign out', openDialog()!));
    expect(kept(ME)).toEqual([]);
  });

  it('asks as before; the line only when something is unsent', async () => {
    await show(<SignOut userId={ME} />);
    await press(button('Sign out'));
    expect(openDialog()!.textContent).toContain("You'll need your email and password");
    expect(openDialog()!.textContent).not.toContain('workout changes');
    act(() => openDialog()!.close());
    planned(OTHER);
    await press(button('Sign out'));
    expect(openDialog()!.textContent).not.toContain('workout changes');
    act(() => openDialog()!.close());
    keep(ME);
    await press(button('Sign out'));
    expect(openDialog()!.textContent).toContain(UNSENT_LINE.some);
    await press(button('Sign out', openDialog()!));
    expect(sent).toEqual(['/auth/sign-out']);
    expect(kept(ME)).toEqual([]);
    expect(kept(OTHER)).toEqual(['planned']);
  });
});

describe('Sign out everywhere', () => {
  const card = <SecurityCard userId={ME} data={{ email: 'a@b.test', passkeys: [], authenticator: true, codesLeft: 10, trustedDevices: 1 }} />;

  it('says so when something is unsent, and leaves the clearing to the sign-in page (a refused one loses nothing)', async () => {
    await show(card);
    await press(button('Sign out everywhere'));
    expect(document.body.textContent).toContain('That includes this one.');
    expect(document.body.textContent).not.toContain('workout changes');
    act(() => root.unmount());
    root = createRoot(host);
    keep(ME);
    await show(card);
    await press(button('Sign out everywhere'));
    expect(document.body.textContent).toContain(UNSENT_LINE.some);
    expect(kept(ME)).toEqual(['message', 'page', 'planned', 'sets']);
    // The server hears whose page asked: another tab may have switched the account since.
    await press([...document.querySelectorAll('button')].filter((b) => b.textContent === 'Sign out everywhere').at(-1)!);
    expect(signOutEverywhere).toHaveBeenCalledWith(ME);
  });
});

describe('the sign-in page', () => {
  it('chosen here: everything goes', async () => {
    keep(ME);
    keep(OTHER);
    await show(<AfterSignOut ended={{ userId: ME, chosen: true, mark: 'm1' }} />);
    expect(kept(ME)).toEqual([]);
    expect(kept(OTHER)).toEqual(['message', 'page', 'planned', 'sets']);
  });
  it('ended by the server or from another browser: unsent work stays', async () => {
    keep(ME);
    await show(<AfterSignOut ended={{ userId: ME, chosen: false, mark: 'm1' }} />);
    expect(kept(ME)).toEqual(['planned', 'sets']);
  });
  it('once per sign-out: Back or a reload clears nothing new, the next sign-out does', async () => {
    const visit = async (mark: string) => {
      act(() => root.unmount());
      root = createRoot(host);
      await show(<AfterSignOut ended={{ userId: ME, chosen: true, mark }} />);
    };
    keep(ME);
    await visit('m1');
    expect(kept(ME)).toEqual([]);
    keep(ME);
    await visit('m1');
    expect(kept(ME)).toEqual(['message', 'page', 'planned', 'sets']);
    await visit('m2');
    expect(kept(ME)).toEqual([]);
  });
  it('a session that ran out: nothing goes', async () => {
    keep(ME);
    await show(<AfterSignOut ended={null} />);
    expect(kept(ME)).toEqual(['message', 'page', 'planned', 'sets']);
  });
});

it('the code step: signed out because a sign-in method was taken off, unsent work stays', async () => {
  keep(ME);
  verifyCode.mockResolvedValue({ ok: false, code: 'two_step_method_removed' });
  await show(verify);
  const input = host.querySelector<HTMLInputElement>('input[name="code"]')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '123456');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await press(button('Verify'));
  expect(verifyCode).toHaveBeenCalled();
  expect(kept(ME)).toEqual(['planned', 'sets']);
});

it('no page posts to /auth/sign-out by itself: every button goes through these two', () => {
  const src = join(__dirname, '..', '..');
  const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx') && !f.includes('.test.'));
  expect(files.filter((f) => /action="\/auth\/sign-out"/.test(readFileSync(join(src, f), 'utf8'))).sort()).toEqual([
    'components/sign-out/sign-out-form.tsx',
    'components/sign-out/sign-out-question.tsx',
  ]);
});
