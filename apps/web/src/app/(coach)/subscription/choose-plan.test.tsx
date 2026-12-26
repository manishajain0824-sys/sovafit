// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('./actions', () => ({ startCheckout: vi.fn() }));
vi.mock('@/lib/use-history-layer', () => ({ useHistoryLayer: () => ({ release: () => Promise.resolve() }) }));
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;

const { ChoosePlan } = await import('./choose-plan');
const { CheckoutStage } = await import('./checkout-stage');

const words = { version: 'words-2', sentence: 'Test: {plan}, each {period}, {price}.' };
type Props = Partial<Parameters<typeof ChoosePlan>[0]>;
const show = (p: Props = {}) => act(() => root.render(<ChoosePlan words={words} market="inr" {...p} />));
const dialog = () => document.querySelector('dialog');
const tick = () => act(() => dialog()!.querySelector('input')!.click());
const go = async () => {
  act(() => button('Continue to payment').click());
  await settle();
};
/** Choose, tick, continue. */
async function buy(name: string) {
  act(() => button(name).click());
  await settle();
  tick();
  await go();
}
const consent = (amountMinor: number, currency = 'INR', firstPaymentAt: string | null = null) => ({ version: 'words-2', amountMinor, currency, firstPaymentAt });

let root: Root;
let host: HTMLElement;
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === name)!;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  refresh.mockClear();
  delete (window as { Razorpay?: unknown }).Razorpay;
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('ChoosePlan', () => {
  it('shows what recurs before the payment window: price and renewal, monthly then yearly', () => {
    show({ onStart: vi.fn() });
    expect(host.textContent).toContain('₹1,499 a month');
    expect(host.textContent).toContain('Plans renew until you cancel.');
    act(() => button('Yearly').click());
    expect(host.textContent).toContain('₹14,990 a year');
  });

  it('a double tap starts one checkout; the buttons stay disabled while it runs', async () => {
    let release!: (v: { ok: false; code: 'checkout_busy' }) => void;
    const onStart = vi.fn(() => new Promise<{ ok: false; code: 'checkout_busy' }>((r) => (release = r)));
    show({ onStart });
    act(() => {
      button('Choose Pro').click();
      button('Choose Pro').click();
    });
    await settle();
    expect(document.querySelectorAll('dialog')).toHaveLength(1);
    tick();
    act(() => {
      button('Continue to payment').click();
      button('Continue to payment').click();
      button('Choose Solo').click();
    });
    await settle();
    expect(button('Opening Razorpay…')).toBeDefined();
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith({ tier: 'pro', interval: 'monthly', consent: consent(199900) });
    expect(button('Choose Solo').getAttribute('aria-disabled')).toBe('true');
    release({ ok: false, code: 'checkout_busy' });
    await settle();
    expect(host.textContent).toContain('a lot of payments');
    expect(button('Choose Solo').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('sends the chosen interval and opens Checkout with the subscription id; the plan is not claimed as active', async () => {
    const opened: Record<string, unknown>[] = [];
    (window as unknown as { Razorpay: unknown }).Razorpay = class {
      constructor(public options: Record<string, unknown>) {
        opened.push(options);
      }
      open() {}
      on() {}
    };
    const onStart = vi.fn(() => Promise.resolve({ ok: true as const, subscriptionId: 'sub_1', keyId: 'rzp_test_k' }));
    show({ onStart });
    act(() => button('Yearly').click());
    await buy('Choose Studio');
    expect(dialog()).toBeNull();
    expect(onStart).toHaveBeenCalledWith({ tier: 'studio', interval: 'yearly', consent: consent(2499000) });
    expect(opened[0]).toMatchObject({ key: 'rzp_test_k', subscription_id: 'sub_1' });
    (opened[0]!.handler as () => void)();
    await settle();
    expect(host.textContent).toContain('being confirmed');
    expect(refresh).toHaveBeenCalled();
    // After a payment nothing can be tapped: a second tap would create a second subscription.
    expect(button('Choose Studio').getAttribute('aria-disabled')).toBe('true');
    expect(button('Choose Solo').getAttribute('aria-disabled')).toBe('true');
    act(() => button('Choose Solo').click());
    await settle();
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('closing the Checkout window frees the buttons again', async () => {
    const opened: Record<string, unknown>[] = [];
    (window as unknown as { Razorpay: unknown }).Razorpay = class {
      constructor(options: Record<string, unknown>) {
        opened.push(options);
      }
      open() {}
      on() {}
    };
    const onStart = vi.fn(() => Promise.resolve({ ok: true as const, subscriptionId: 'sub_1', keyId: 'k' }));
    show({ onStart });
    await buy('Choose Solo');
    expect(button('Choose Pro').getAttribute('aria-disabled')).toBe('true');
    act(() => (opened[0]!.modal as { ondismiss: () => void }).ondismiss());
    expect(button('Choose Pro').getAttribute('aria-disabled')).not.toBe('true');
  });
});

describe('the step before paying', () => {
  const never = () => vi.fn(() => new Promise<never>(() => undefined));
  it('renew-1: name, clients and price per plan', () => {
    show({ market: 'usd' });
    expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'SoloUp to 15 clients$29 a monthChoose Solo', 'ProUp to 30 clients$39 a monthChoose Pro', 'StudioUp to 50 clients$49 a monthChoose Studio']);
  });
  it('renew-2: the box starts empty, with the saved words and the price in bold; empty again the next time', async () => {
    show({ market: 'usd' });
    act(() => button('Choose Pro').click());
    await settle();
    const input = () => dialog()!.querySelector('input')!;
    expect(input().checked).toBe(false);
    expect(dialog()!.querySelector('label')!.textContent).toBe('Test: Pro, each month, $39.');
    expect(dialog()!.querySelector('label strong')!.textContent).toBe('$39');
    tick();
    act(() => button('Not now').click());
    await settle();
    expect(dialog()).toBeNull();
    act(() => button('Choose Pro').click());
    await settle();
    expect(input().checked).toBe(false);
  });
  it('renew-3: without a tick nothing starts: the box says what is missing and takes the focus', async () => {
    const onStart = never();
    show({ onStart });
    act(() => button('Choose Pro').click());
    await settle();
    await go();
    const input = dialog()!.querySelector('input')!;
    expect(onStart).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const error = document.getElementById(input.getAttribute('aria-describedby')!)!;
    expect(error.textContent).toBe('Tick the box to continue.');
    expect(error.querySelector('svg')).not.toBeNull();
    tick();
    expect(dialog()!.textContent).not.toContain('Tick the box');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });
  it('renew-8: no connection: the tick stays, nothing was charged, and it can be tried again', async () => {
    const onStart = vi.fn(() => Promise.reject(new Error('offline')));
    show({ onStart });
    await buy('Choose Pro');
    expect(dialog()!.textContent).toContain('Couldn’t open the payment page. You haven’t been charged. Check your connection and try again.');
    expect(dialog()!.querySelector('input')!.checked).toBe(true);
    await go();
    expect(onStart).toHaveBeenCalledTimes(2);
  });
  it('a refusal says why; the page is read again when the dialog closes', async () => {
    show({ onStart: vi.fn(() => Promise.resolve({ ok: false as const, code: 'checkout_changed' as const })) });
    await buy('Choose Pro');
    expect(dialog()!.textContent).toContain('The price or the words have changed.');
    expect(refresh).not.toHaveBeenCalled();
    act(() => button('Not now').click());
    await settle();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('another first payment than shown: asked again with the new amount and an empty box, never sent on', async () => {
    const end = new Date(Date.now() + 5 * 86_400_000).toISOString();
    const onStart = vi.fn().mockResolvedValueOnce({ ok: false, code: 'checkout_first_payment', firstPaymentAt: null }).mockResolvedValue({ ok: false, code: 'checkout_busy' });
    show({ onStart, trialEndsAt: end });
    act(() => button('Choose Solo').click());
    await settle();
    expect(dialog()!.textContent).toContain('You pay todayNothing');
    tick();
    await go();
    expect(onStart).toHaveBeenLastCalledWith({ tier: 'solo', interval: 'monthly', consent: consent(149900, 'INR', end) });
    expect(dialog()!.textContent).toContain('You pay today₹1,499');
    expect(dialog()!.textContent).toContain('What you pay today has changed.');
    expect(dialog()!.querySelector('input')!.checked).toBe(false);
    await go();
    expect(onStart).toHaveBeenCalledTimes(1);
    tick();
    await go();
    expect(onStart).toHaveBeenLastCalledWith({ tier: 'solo', interval: 'monthly', consent: consent(149900) });
  });
  it('every colour is a token with a light and a dark value', () => {
    const css = readFileSync(join(process.cwd(), 'src/app/(coach)/subscription/subscription.module.css'), 'utf8');
    const part = css.slice(css.indexOf('/* Choosing a plan'), css.indexOf('/* The plan card and the old'));
    expect(part).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
    for (const token of ['--ct-error', '--ct-error-bg', '--ct-card-nest', '--ct-control-edge']) expect(part).toContain(`var(${token})`);
  });
});

describe('after paying', () => {
  const opened: Record<string, unknown>[] = [];
  const pay = async (name: string, props: Props = {}) => {
    opened.length = 0;
    (window as unknown as { Razorpay: unknown }).Razorpay = class {
      constructor(options: Record<string, unknown>) { opened.push(options); }
      open() {}
      on() {}
    };
    stage({}, props);
    await buy(name);
    act(() => (opened[0]!.handler as () => void)());
    await settle();
  };
  const onStart = () => Promise.resolve({ ok: true as const, subscriptionId: 'sub_1', keyId: 'k' });
  const stage = (server: { running?: boolean; chosen?: boolean } = {}, props: Props = {}) => act(() => root.render(
    <CheckoutStage running={server.running ?? false} chosen={server.chosen ?? false} seatsInUse={5}>
      <p>The cards</p>
      <ChoosePlan words={words} market="usd" onStart={onStart} {...props} />
    </CheckoutStage>));

  beforeEach(() => vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-24T09:00:00Z')));
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renew-9: "Confirming" with the price, the next payment and the clients, and nothing left to press', async () => {
    await pay('Choose Pro');
    expect(host.textContent).toBe('Pro planConfirmingPrice$39 a monthNext payment24 January 2027'
      + 'Thank you! Your payment is being confirmed. This page updates by itself, and a receipt is on its way to your email.'
      + 'Clients5 of 30 active clients. Pending invites count until they’re accepted or cancelled.');
    expect(host.querySelectorAll('button')).toHaveLength(0);
    expect(document.activeElement?.textContent).toBe('Pro plan');
  });
  it('stays until the server says the plan runs; an approval alone is not a payment', async () => {
    await pay('Choose Pro');
    stage({ chosen: true });
    expect(host.textContent).toContain('Confirming');
    stage({ running: true });
    expect(host.textContent).toContain('The cards');
    stage();
    expect(host.textContent).toContain('The cards');
  });
  it('Solo on the trial: no payment and no receipt are claimed, and the approval is enough', async () => {
    await pay('Choose Solo', { trialEndsAt: '2027-01-02T09:00:00Z' });
    expect(host.textContent).toContain('First payment2 January 2027Thank you! Your plan is being confirmed. This page updates by itself.');
    expect(host.textContent).not.toContain('receipt');
    stage({ chosen: true });
    expect(host.textContent).toContain('The cards');
  });
  it('looks again by itself, and stops once it is confirmed', async () => {
    await pay('Choose Pro');
    act(() => root.unmount());
    root = createRoot(host);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    stage();
    await act(async () => {
      button('Choose Pro').click();
      await vi.advanceTimersByTimeAsync(1);
    });
    tick();
    await act(async () => {
      button('Continue to payment').click();
      await vi.advanceTimersByTimeAsync(1);
    });
    act(() => (opened.at(-1)!.handler as () => void)());
    refresh.mockClear();
    act(() => void vi.advanceTimersByTime(10_000));
    expect(refresh).toHaveBeenCalledTimes(2);
    stage({ running: true });
    act(() => void vi.advanceTimersByTime(60_000));
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
