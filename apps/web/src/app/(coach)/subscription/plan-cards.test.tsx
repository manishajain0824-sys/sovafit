// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingState, OwnerPayments } from '@caltracker/shared';
import type { CancelPlanOutcome, CheckPlanOutcome } from './actions';
import { planView } from './plan-view';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('./actions', () => ({ cancelPlan: vi.fn(), checkPlan: vi.fn() }));
vi.mock('@/lib/use-history-layer', () => ({ useHistoryLayer: () => ({ release: () => Promise.resolve() }) }));
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;

const { PlanCards } = await import('./plan-cards');

const NOW = Date.parse('2026-12-24T09:00:00Z');
const pays = (o: Partial<OwnerPayments> = {}): OwnerPayments => ({
  cancelRequest: 'none', cancelRequestedAt: null, paymentsStoppedAt: null, mayStillCharge: true, newPlanBlocked: 'already_subscribed',
  endedPlan: null, cancelledOn: null, subscriptionPlan: { tier: 'pro', interval: 'month' },
  checkout: { countrySupported: true, consent: { version: 'words-2', sentence: 'Test: {plan}, each {period}, {price}.' } }, ...o,
});
const view = (o: Partial<BillingState>) => planView({
  billing: { enforced: true, isOwner: true, status: 'active', tier: 'pro', interval: 'month', limit: 30, active: 18, paused: 0, seatsInUse: 18,
    trialEndsAt: null, currentPeriodEnd: '2027-01-14T00:00:00Z', cancelAtPeriodEnd: false, payments: pays(), ...o } as BillingState,
  trial: { kind: 'trial', daysLeft: 9, endsAt: '2027-01-02T09:00:00Z' }, market: 'usd', switches: { checkout: true, cancel: true }, paidAt: null, now: NOW });
const running = view({});
const over = (p: Partial<OwnerPayments> = {}, status: 'lapsed' | 'trialing' = 'lapsed') =>
  view({ status, tier: 'free', limit: 5, currentPeriodEnd: null, payments: pays({ newPlanBlocked: 'old_plan_not_ended',
    endedPlan: { tier: 'pro', endedAt: '2026-12-23T08:00:00Z', reason: 'payments_failed' }, ...p }) });
const DONE = { cancelRequest: 'confirmed', mayStillCharge: false, newPlanBlocked: null, paymentsStoppedAt: '2026-12-26T08:00:00Z' } as const;
const GREEN = 'The payments are stopped. Your card won’t be tried again for your old Pro plan.';

let root: Root;
let host: HTMLElement;
let answer: (o: CancelPlanOutcome | Error) => Promise<void>;
let onCheck: ReturnType<typeof vi.fn<() => Promise<CheckPlanOutcome>>>;
let onCancel: ReturnType<typeof vi.fn<() => Promise<CancelPlanOutcome>>>;
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const button = (name: string, last = false) => {
  const all = [...document.querySelectorAll('button')].filter((b) => b.textContent === name);
  return last ? all.at(-1)! : all[0]!;
};
const dialog = () => document.querySelector('dialog');
const show = (v: ReturnType<typeof view>, summary: string | null = null) => act(() => root.render(<PlanCards view={v} summary={summary} onCancel={onCancel} onCheck={onCheck} />));
async function press(name: string) {
  button(name).focus();
  act(() => button(name).click());
  await settle();
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  refresh.mockClear();
  onCheck = vi.fn(() => Promise.resolve({ state: 'nothing' as const }));
  onCancel = vi.fn(() => new Promise<CancelPlanOutcome>((resolve, reject) => {
    answer = async (o) => {
      if (o instanceof Error) reject(o);
      else resolve(o);
      await settle();
    };
  }));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the question', () => {
  it('is an alert dialog read out with its points, and focus starts on the safe button', async () => {
    show(running);
    await press('Cancel plan');
    expect(dialog()?.getAttribute('role')).toBe('alertdialog');
    const described = document.getElementById(dialog()?.getAttribute('aria-describedby') ?? '');
    expect(described?.textContent).toContain('You keep Pro until 14 January 2027. It’s already paid for.');
    expect(described?.querySelector('strong')?.textContent).toBe('14 January 2027');
    expect(document.activeElement).toBe(button('Keep my plan'));
    // Tab order: the safe button first, the red one last.
    const names = [...dialog()!.querySelectorAll('button')].map((b) => b.textContent);
    expect(names.indexOf('Keep my plan')).toBeLessThan(names.lastIndexOf('Cancel plan'));
  });
  it('Keep my plan: nothing is asked, and focus goes back to the button', async () => {
    show(running);
    await press('Cancel plan');
    await press('Keep my plan');
    expect(dialog()).toBeNull();
    expect(onCancel).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button('Cancel plan'));
  });
  it('cancel-5 / stop-3: one request however often it is pressed, sending nothing; both buttons wait', async () => {
    show(over());
    await press('Stop the payments');
    act(() => {
      button('Stop the payments', true).click();
      button('Stop the payments', true).click();
    });
    await settle();
    expect(onCancel.mock.calls).toEqual([[]]);
    expect(button('Stopping…')).toBeTruthy();
    expect(button('Not now').getAttribute('aria-disabled')).toBe('true');
    await answer({ state: 'changed' });
    expect(dialog()).toBeNull();
  });
});

describe('the answer', () => {
  const ask = async (v: ReturnType<typeof view>, name: string) => {
    show(v);
    await press(name);
    act(() => button(name, true).click());
    await settle();
  };
  it.each(['changed', 'waiting', 'stopped'] as const)('%s: closes, reads the page again, and says nothing by itself about the plan', async (state) => {
    await ask(running, 'Cancel plan');
    await answer({ state });
    expect(dialog()).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toMatch(/cancelled|stopped/i);
  });
  const said = () => dialog()?.querySelector('[role="status"]')?.textContent;
  it.each([new Error('network'), { state: 'unknown' } as const])('cancel-6: no answer, and nothing was saved: the drawn words, and it can be pressed again', async (lost) => {
    await ask(running, 'Cancel plan');
    await answer(lost);
    expect(onCheck).toHaveBeenCalledTimes(1);
    expect(said()).toBe('Couldn’t cancel. Your plan is still running. Check your connection and try again.');
    expect(refresh).not.toHaveBeenCalled();
    expect(button('Keep my plan').getAttribute('aria-disabled')).not.toBe('true');
    // The second press finds what the first one saved after all.
    act(() => button('Cancel plan', true).click());
    await settle();
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(said()).toBe('');
    await answer({ state: 'waiting' });
    expect(dialog()).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it.each(['waiting', 'changed', 'stopped'] as const)('no answer, but the plan says %s: closes and shows that', async (state) => {
    onCheck.mockResolvedValue({ state });
    await ask(running, 'Cancel plan');
    await answer(new Error('network'));
    expect(dialog()).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('no answer, and the plan can’t be read either: says that it isn’t known', async () => {
    onCheck.mockRejectedValue(new Error('network'));
    await ask(running, 'Cancel plan');
    await answer(new Error('network'));
    expect(said()).toBe('No connection. We can’t tell yet if your plan was cancelled. Check your connection and try again.');
  });
  it('Stop the payments: the same, in its own words', async () => {
    await ask(over(), 'Stop the payments');
    await answer(new Error('network'));
    expect(said()).toBe('Couldn’t stop the payments. Razorpay may still try your card. Check your connection and try again.');
    onCheck.mockResolvedValue({ state: 'unknown' });
    act(() => button('Stop the payments', true).click());
    await settle();
    await answer(new Error('network'));
    expect(said()).toBe('No connection. We can’t tell yet if the payments were stopped. Check your connection and try again.');
  });
  it('both buttons wait until the plan is read again', async () => {
    let read!: (o: CheckPlanOutcome) => void;
    onCheck.mockImplementation(() => new Promise((r) => (read = r)));
    await ask(running, 'Cancel plan');
    await answer(new Error('network'));
    expect(button('Cancelling…').getAttribute('aria-disabled')).toBe('true');
    expect(said()).toBe('');
    read({ state: 'nothing' });
    await settle();
    expect(button('Cancelling…')).toBeUndefined();
  });
  it('nothing was asked of Razorpay: says so, with the support address as a link', async () => {
    await ask(running, 'Cancel plan');
    await answer({ state: 'failed' });
    expect(dialog()?.textContent).toContain('We couldn’t cancel your plan. Please try again');
    expect(dialog()?.querySelector('a')?.getAttribute('href')).toBe('mailto:support@sovafit.app');
  });
  it('stop-4: the green message instead of the row, and focus on the plan because its button is gone', async () => {
    await ask(over(), 'Stop the payments');
    await answer({ state: 'stopped' });
    show(over(DONE));
    await settle();
    expect(host.textContent).toContain(GREEN);
    expect(host.textContent).not.toContain('Stopped 26 December 2026');
    expect(button('Stop the payments')).toBeUndefined();
    expect(document.activeElement?.textContent).toBe('Free plan');
  });
  it('stop-6: on a later visit the row, no green message', () => {
    show(over(DONE));
    expect(host.textContent).not.toContain(GREEN);
    expect(host.textContent).toContain('Stopped 26 December 2026');
  });
  it('answered stopped, but the page then reads that more may charge: the button, never the green message', async () => {
    await ask(over(), 'Stop the payments');
    await answer({ state: 'stopped' });
    show(over({ cancelRequest: 'confirmed' }));
    await settle();
    expect(host.textContent).not.toContain(GREEN);
    expect(button('Stop the payments')).toBeTruthy();
  });
  it('old-1: the green message sits in the old plan’s card; later that card is gone', async () => {
    await ask(over({}, 'trialing'), 'Stop the payments');
    await answer({ state: 'stopped' });
    show(over(DONE, 'trialing'));
    await settle();
    expect(host.querySelector('[data-testid="old-plan-card"]')?.textContent).toBe(`Your old Pro plan${GREEN}`);
    expect(host.querySelector('[data-testid="plan-card"]')?.textContent).not.toContain('Stopped');
  });
});

describe('the cards', () => {
  it('old-1: the button is in the old plan’s card', () => {
    show(over({}, 'trialing'));
    expect(host.querySelector('[data-testid="old-plan-card"] button')?.textContent).toBe('Stop the payments');
    expect(host.querySelector('[data-testid="plan-card"] button')).toBeNull();
  });
  it('a comped account keeps its one sentence', () => {
    show(view({ status: 'comped', tier: 'pro', payments: pays({ mayStillCharge: false }) }), 'Free of charge.');
    expect(host.textContent).toBe('Free of charge.');
  });
  it('messages use the tokens that are contrast-checked in light and dark, no fixed colours', () => {
    const css = readFileSync(join(process.cwd(), 'src/app/(coach)/subscription/subscription.module.css'), 'utf8');
    for (const [tone, edge, bg] of [['waiting', 'warning', 'warning-bg'], ['failed', 'error', 'error-bg'], ['stopped', 'success-text', 'success-bg']]) {
      expect(css).toContain(`.message[data-tone='${tone}'] { border-color: var(--ct-${edge}); background: var(--ct-${bg}); color: var(--ct-${edge}); }`);
    }
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i);
  });
});
