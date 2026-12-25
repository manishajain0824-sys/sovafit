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
});
