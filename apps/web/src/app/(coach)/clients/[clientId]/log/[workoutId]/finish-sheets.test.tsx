// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await -- act() takes an async callback */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UntickedSheet } from './finish-sheets';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('./session.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock('@/components/ui/button.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock('@/lib/open-layer', () => ({
  openLayer: (d: HTMLDialogElement) => d.setAttribute('open', ''),
}));
let phone = true;
window.matchMedia = ((q: string) => ({ matches: phone && q.includes('max-width'), media: q })) as unknown as typeof window.matchMedia;

afterEach(() => {
  document.body.innerHTML = '';
});

async function show(busy = false) {
  const el = document.createElement('div');
  document.body.append(el);
  const root = createRoot(el);
  const calls = { keep: 0, all: 0, anyway: 0 };
  await act(async () => {
    root.render(
      <UntickedSheet open={2} done={4} rows={[]} clientName="Dana" busy={busy}
        onMarkAllAndFinish={() => { calls.all += 1; }} onFinishAnyway={() => { calls.anyway += 1; }} onKeepLogging={() => { calls.keep += 1; }} />,
    );
  });
  const dialog = document.querySelector('dialog')!;
  // jsdom: close() fires no events; the real browser fires `close`.
  dialog.close = () => { dialog.removeAttribute('open'); dialog.dispatchEvent(new Event('close')); };
  return { dialog, calls };
}

function touch(target: Element, type: string, y: number, t: number) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'touches', { value: type === 'touchend' ? [] : [{ clientX: 50, clientY: y }] });
  Object.defineProperty(e, 'timeStamp', { value: t });
  target.dispatchEvent(e);
}

describe('Finish sheet (UntickedSheet)', () => {
  it('a tap on the sheet’s own padding (empty space inside it) does not close it', async () => {
    const { dialog, calls } = await show();
    dialog.getBoundingClientRect = () => ({ left: 0, right: 390, top: 300, bottom: 800, width: 390, height: 500, x: 0, y: 300, toJSON: () => ({}) });
    await act(async () => { dialog.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 310 })); });
    expect(calls.keep).toBe(0);
    expect(dialog.hasAttribute('open')).toBe(true);
  });
  it('a tap on the dimmed page above it still means Keep logging', async () => {
    const { dialog, calls } = await show();
    dialog.getBoundingClientRect = () => ({ left: 0, right: 390, top: 300, bottom: 800, width: 390, height: 500, x: 0, y: 300, toJSON: () => ({}) });
    const down = new MouseEvent('pointerdown', { bubbles: true, clientX: 200, clientY: 100 });
    await act(async () => { dialog.dispatchEvent(down); dialog.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 200, clientY: 100 })); });
    expect(calls.keep).toBe(1);
  });
  it('pulling the sheet down closes it as Keep logging, and finishes nothing', async () => {
    const { dialog, calls } = await show();
    const title = dialog.querySelector('h2')!;
    await act(async () => {
      touch(title, 'touchstart', 100, 0);
      touch(title, 'touchmove', 160, 400);
      touch(title, 'touchmove', 260, 800);
      touch(title, 'touchend', 260, 801);
    });
    expect(calls).toEqual({ keep: 1, all: 0, anyway: 0 });
  });
  it('a short pull springs back and the sheet stays', async () => {
    const { dialog, calls } = await show();
    const title = dialog.querySelector('h2')!;
    await act(async () => {
      touch(title, 'touchstart', 100, 0);
      touch(title, 'touchmove', 140, 900);
      touch(title, 'touchend', 140, 901);
    });
    expect(calls.keep).toBe(0);
    expect(dialog.hasAttribute('open')).toBe(true);
  });
  it('a sheet that is saving does not pull closed', async () => {
    const { dialog, calls } = await show(true);
    const title = dialog.querySelector('h2')!;
    await act(async () => {
      touch(title, 'touchstart', 100, 0);
      touch(title, 'touchmove', 300, 100);
      touch(title, 'touchend', 300, 101);
    });
    expect(calls.keep).toBe(0);
  });
  it('on a wide screen (centred box) a pull does nothing', async () => {
    phone = false;
    const { dialog, calls } = await show();
    const title = dialog.querySelector('h2')!;
    await act(async () => {
      touch(title, 'touchstart', 100, 0);
      touch(title, 'touchmove', 300, 100);
      touch(title, 'touchend', 300, 101);
    });
    phone = true;
    expect(calls.keep).toBe(0);
  });
});
