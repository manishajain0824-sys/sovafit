// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await -- act() takes an async callback */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { AdaptiveDialog } from './adaptive-dialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('./adaptive-dialog.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock('@/lib/use-history-layer', () => ({ useHistoryLayer: () => ({ release: () => Promise.resolve() }) }));
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined })) as unknown as typeof window.matchMedia;

async function askToClose(discardBox = false) {
  const el = document.createElement('div');
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => {
    root.render(<AdaptiveDialog historyId="t" title="T" onClose={() => undefined} dirty discardBox={discardBox}>body</AdaptiveDialog>);
  });
  await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click(); });
  const html = el.innerHTML;
  await act(async () => { root.unmount(); });
  el.remove();
  return html;
}

describe('AdaptiveDialog discard question', () => {
  it('default: the strip above the footer, as every other screen', async () => {
    const html = await askToClose();
    expect(html).toContain('Discard changes?');
    expect(html).toContain('discardPlain');
    expect(html).not.toContain('discardScrim');
    expect(html).not.toContain('discardCard');
  });
  it('discardBox: a centred box over the faded dialog', async () => {
    const html = await askToClose(true);
    expect(html).toContain('discardScrim');
    expect(html).toContain('discardCard');
    expect(html).toContain('Keep editing');
    expect(html).toContain('Discard');
  });
  it('discardTitle: its own question instead of "Discard changes?"', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const root = createRoot(el);
    await act(async () => {
      root.render(<AdaptiveDialog historyId="t" title="T" onClose={() => undefined} dirty discardTitle="Close without saving your codes?" discardText="They're shown only once.">body</AdaptiveDialog>);
    });
    await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click(); });
    expect(el.innerHTML).toContain('Close without saving your codes?');
    expect(el.innerHTML).not.toContain('Discard changes?');
    await act(async () => { root.unmount(); });
    el.remove();
  });
  it('confirmBox: its scrim is not pulled down with the sheet (the question stays on screen)', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const root = createRoot(el);
    await act(async () => {
      root.render(<AdaptiveDialog historyId="t" title="T" onClose={() => undefined} confirmBox={{ title: 'Copy week?', text: 'x', cancelLabel: 'No', goLabel: 'Yes', onGo: () => undefined }}>body</AdaptiveDialog>);
    });
    expect(el.querySelector('.discardScrim')?.hasAttribute('data-no-sheet-pull')).toBe(true);
    await act(async () => { root.unmount(); });
    el.remove();
  });
  it('answers: "Keep editing" and "Discard" by default, a screen can give its own words', async () => {
    for (const [props, keep, close] of [[{}, 'Keep editing', 'Discard'], [{ discardKeepLabel: 'Go back', discardCloseLabel: 'Close anyway' }, 'Go back', 'Close anyway']] as const) {
      const el = document.createElement('div');
      document.body.append(el);
      const root = createRoot(el);
      await act(async () => {
        root.render(<AdaptiveDialog historyId="t" title="T" onClose={() => undefined} dirty {...props}>body</AdaptiveDialog>);
      });
      await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click(); });
      const labels = [...el.querySelectorAll('.discardActions button')].map((b) => b.textContent);
      expect(labels).toEqual([keep, close]);
      await act(async () => { root.unmount(); });
      el.remove();
    }
  });
  it('closes when the unsaved work gets saved after × asked', async () => {
    const onClose = vi.fn();
    const el = document.createElement('div');
    document.body.append(el);
    const root = createRoot(el);
    const render = (dirty: boolean) =>
      root.render(<AdaptiveDialog historyId="t" title="T" onClose={onClose} dirty={dirty}>body</AdaptiveDialog>);
    await act(async () => render(true));
    await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click(); });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => render(false));
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => { root.unmount(); });
    el.remove();
  });
  async function askThen(touch: (el: HTMLElement) => void) {
    const onClose = vi.fn();
    const el = document.createElement('div');
    document.body.append(el);
    const root = createRoot(el);
    const render = (dirty: boolean) =>
      root.render(<AdaptiveDialog historyId="t" title="T" onClose={onClose} dirty={dirty}><input aria-label="f" /><button type="button">Panel cancel</button></AdaptiveDialog>);
    await act(async () => render(true));
    await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click(); });
    await act(async () => touch(el));
    await act(async () => render(false));
    const closed = onClose.mock.calls.length;
    await act(async () => { root.unmount(); });
    el.remove();
    return closed;
  }

  it('stays open when the coach carries on after the question (typing back to the old value)', async () => {
    expect(await askThen((el) => el.querySelector('input')?.dispatchEvent(new Event('input', { bubbles: true })))).toBe(0);
  });

  it('stays open when the coach presses a button in the pop-up after the question (a panel Cancel)', async () => {
    expect(await askThen((el) => el.querySelector('button:not([aria-label])')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))).toBe(0);
  });

  it('stays open when a key is pressed after the question', async () => {
    expect(await askThen((el) => el.querySelector('input')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })))).toBe(0);
  });
});
