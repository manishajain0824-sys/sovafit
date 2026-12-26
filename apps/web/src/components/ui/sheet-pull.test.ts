// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachSheetPull, inHorizontalScroller, isPullDown, pullCloses, scrolledDown, startsOnField } from './sheet-pull';

let reduce = false;
beforeEach(() => {
  reduce = false;
  window.matchMedia = ((q: string) => ({ matches: reduce && q.includes('reduced-motion'), media: q })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('pull rules', () => {
  it('closes past 90 px or on a quick flick, not before', () => {
    expect(pullCloses(91, 0)).toBe(true);
    expect(pullCloses(40, 1.5)).toBe(true);
    expect(pullCloses(90, 0.4)).toBe(false);
    expect(pullCloses(30, 0.2)).toBe(false);
  });
  it('only a mostly vertical move down is a pull', () => {
    expect(isPullDown(2, 20)).toBe(true);
    expect(isPullDown(2, -20)).toBe(false);
    expect(isPullDown(30, 20)).toBe(false);
  });
});

function build(html: string) {
  const dialog = document.createElement('dialog');
  dialog.innerHTML = html;
  document.body.append(dialog);
  return dialog;
}

describe('where a touch may start', () => {
  it('fields and sliders are not pulls, buttons and text are', () => {
    const d = build('<input id="i"><input id="r" type="range"><textarea id="t"></textarea><div role="slider" id="s"></div><button id="b">x</button><p id="p">x</p>');
    const q = (id: string) => d.querySelector(`#${id}`)!;
    expect(['i', 'r', 't', 's'].map((id) => startsOnField(q(id)))).toEqual([true, true, true, true]);
    expect([startsOnField(q('b')), startsOnField(q('p'))]).toEqual([false, false]);
  });
  it('knows scrolled-down content and sideways strips', () => {
    const d = build('<div id="a"><p id="p">x</p></div><div id="h" style="overflow-x:auto"><i id="c"></i></div>');
    const a = d.querySelector('#a')!;
    Object.defineProperty(a, 'scrollTop', { value: 30, configurable: true });
    expect(scrolledDown(d.querySelector('#p')!, d)).toBe(true);
    Object.defineProperty(a, 'scrollTop', { value: 0, configurable: true });
    expect(scrolledDown(d.querySelector('#p')!, d)).toBe(false);
    const h = d.querySelector('#h')!;
    Object.defineProperty(h, 'scrollWidth', { value: 900 });
    Object.defineProperty(h, 'clientWidth', { value: 300 });
    expect(inHorizontalScroller(d.querySelector('#c')!, d)).toBe(true);
    expect(inHorizontalScroller(d.querySelector('#p')!, d)).toBe(false);
  });
});

type Pt = { x: number; y: number };
function touch(dialog: Element, type: string, points: Pt[], target: Element = dialog, timeStamp = 0) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'touches', { value: points.map((p) => ({ clientX: p.x, clientY: p.y })) });
  Object.defineProperty(e, 'timeStamp', { value: timeStamp });
  target.dispatchEvent(e);
  return e;
}

function setup(html = '<h2 id="h">T</h2><button id="b">Go</button><div id="s"><p id="p">text</p></div><input id="f">', o: { sheet?: boolean; can?: boolean } = {}) {
  const dialog = build(html);
  const onPull = vi.fn();
  attachSheetPull(dialog, { isSheet: () => o.sheet ?? true, canPull: () => o.can ?? true, onPull });
  const h = dialog.querySelector('#h')!;
  /** A finger down at y=100, moving to `to` over `ms`, then up. */
  const drag = (to: number, ms: number, target: Element = h, end: 'touchend' | 'touchcancel' = 'touchend') => {
    touch(dialog, 'touchstart', [{ x: 50, y: 100 }], target, 0);
    const move = touch(dialog, 'touchmove', [{ x: 50, y: 100 + (to - 100) / 2 }], target, ms / 2);
    const move2 = touch(dialog, 'touchmove', [{ x: 50, y: to }], target, ms);
    touch(dialog, end, [], target, ms + 1);
    return { move, move2 };
  };
  return { dialog, onPull, drag, h };
}

describe('attachSheetPull', () => {
  it('a long pull closes and prevents the page scroll while it follows the finger', () => {
    const { dialog, onPull, drag } = setup();
    const { move2 } = drag(260, 800);
    expect(move2.defaultPrevented).toBe(true);
    expect(onPull).toHaveBeenCalledTimes(1);
    expect(dialog.style.transform).toBe('');
  });
  it('a quick flick closes', () => {
    const { onPull, drag } = setup();
    drag(150, 30);
    expect(onPull).toHaveBeenCalledTimes(1);
  });
  it('a quick pull, then a pause with the finger resting, then letting go springs back (old speed does not count)', () => {
    const { dialog, onPull, h } = setup();
    touch(dialog, 'touchstart', [{ x: 50, y: 100 }], h, 0);
    touch(dialog, 'touchmove', [{ x: 50, y: 110 }], h, 10);
    touch(dialog, 'touchmove', [{ x: 50, y: 120 }], h, 20); // 1 px/ms... then faster:
    touch(dialog, 'touchmove', [{ x: 50, y: 140 }], h, 30); // 2 px/ms
    touch(dialog, 'touchend', [], h, 1030); // a second later
    expect(onPull).not.toHaveBeenCalled();
    expect(dialog.style.transform).toBe('');
  });
  it('the same quick pull let go at once still closes', () => {
    const { dialog, onPull, h } = setup();
    touch(dialog, 'touchstart', [{ x: 50, y: 100 }], h, 0);
    touch(dialog, 'touchmove', [{ x: 50, y: 110 }], h, 10);
    touch(dialog, 'touchmove', [{ x: 50, y: 120 }], h, 20);
    touch(dialog, 'touchmove', [{ x: 50, y: 140 }], h, 30);
    touch(dialog, 'touchend', [], h, 60);
    expect(onPull).toHaveBeenCalledTimes(1);
  });
  it('a row you drag (draggable) or a marked handle keeps its own touches', () => {
    const { dialog, onPull, drag } = setup('<h2 id="h">T</h2><ul><li draggable="true"><span id="d">row</span></li></ul><span data-no-sheet-pull><b id="m">⠿</b></span>');
    drag(300, 100, dialog.querySelector('#d')!);
    drag(300, 100, dialog.querySelector('#m')!);
    expect(onPull).not.toHaveBeenCalled();
  });
  it('a short slow pull springs back and does not close', () => {
    const { dialog, onPull, drag } = setup();
    drag(160, 900);
    expect(onPull).not.toHaveBeenCalled();
    expect(dialog.style.transform).toBe('');
  });
  it('the sheet follows the finger while it is down', () => {
    const { dialog, h } = setup();
    touch(dialog, 'touchstart', [{ x: 50, y: 100 }], h, 0);
    touch(dialog, 'touchmove', [{ x: 50, y: 170 }], h, 500);
    expect(dialog.style.transform).toBe('translateY(70px)');
  });
  it('a pull that starts on a button does not press it afterwards', () => {
    const { dialog, drag } = setup();
    const press = vi.fn();
    dialog.querySelector('#b')!.addEventListener('click', press);
    drag(260, 800, dialog.querySelector('#b')!);
    dialog.querySelector('#b')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(press).not.toHaveBeenCalled();
  });
  it('a tap never closes and still presses', () => {
    const { dialog, onPull } = setup();
    const press = vi.fn();
    const b = dialog.querySelector('#b')!;
    b.addEventListener('click', press);
    touch(dialog, 'touchstart', [{ x: 50, y: 100 }], b, 0);
    touch(dialog, 'touchend', [], b, 60);
    b.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onPull).not.toHaveBeenCalled();
    expect(press).toHaveBeenCalledTimes(1);
  });
  it('scrolling content that is not at the top is left to scroll', () => {
    const { dialog, onPull, drag } = setup();
    Object.defineProperty(dialog.querySelector('#s')!, 'scrollTop', { value: 20 });
    const { move2 } = drag(300, 300, dialog.querySelector('#p')!);
    expect(move2.defaultPrevented).toBe(false);
    expect(onPull).not.toHaveBeenCalled();
  });
  it('scrolling up, or sideways, never pulls', () => {
    const { onPull, drag } = setup();
    drag(0, 100);
    expect(onPull).not.toHaveBeenCalled();
  });
  it('a touch that starts on a field is the field’s', () => {
    const { onPull, drag } = setup();
    drag(300, 100, document.querySelector('#f')!);
    expect(onPull).not.toHaveBeenCalled();
  });
  it('a pull from the body while the keyboard is up is ignored, from the handle it works', () => {
    const { dialog, onPull, drag } = setup('<span id="g" data-sheet-grab></span><p id="p">x</p><input id="f">');
    dialog.setAttribute('open', '');
    (dialog.querySelector('#f') as HTMLInputElement).focus();
    expect(document.activeElement?.id).toBe('f');
    drag(300, 100, dialog.querySelector('#p')!);
    expect(onPull).not.toHaveBeenCalled();
    drag(300, 100, dialog.querySelector('#g')!);
    expect(onPull).toHaveBeenCalledTimes(1);
  });
  it('a cancelled touch springs back without closing', () => {
    const { dialog, onPull, drag } = setup();
    drag(300, 100, undefined, 'touchcancel');
    expect(onPull).not.toHaveBeenCalled();
    expect(dialog.style.transform).toBe('');
  });
  it('a second finger cancels the pull', () => {
    const { dialog, onPull, h } = setup();
    touch(dialog, 'touchstart', [{ x: 50, y: 100 }], h, 0);
    touch(dialog, 'touchmove', [{ x: 50, y: 150 }], h, 100);
    touch(dialog, 'touchstart', [{ x: 50, y: 150 }, { x: 90, y: 150 }], h, 110);
    touch(dialog, 'touchmove', [{ x: 50, y: 300 }, { x: 90, y: 300 }], h, 120);
    touch(dialog, 'touchend', [{ x: 90, y: 300 }], h, 130);
    touch(dialog, 'touchend', [], h, 140);
    expect(onPull).not.toHaveBeenCalled();
    expect(dialog.style.transform).toBe('');
  });
  it('a sheet that must stay (saving) does not move', () => {
    const { dialog, onPull, drag, h } = setup(undefined, { can: false });
    drag(300, 100);
    expect(onPull).not.toHaveBeenCalled();
    touch(dialog, 'touchstart', [{ x: 50, y: 100 }], h, 0);
    touch(dialog, 'touchmove', [{ x: 50, y: 200 }], h, 50);
    expect(dialog.style.transform).toBe('');
  });
  it('a centred dialog (iPad, desktop width) is not a sheet', () => {
    const { onPull, drag } = setup(undefined, { sheet: false });
    drag(300, 100);
    expect(onPull).not.toHaveBeenCalled();
  });
  it('a dialog inside the sheet keeps its own touches', () => {
    const { dialog, onPull, drag } = setup('<h2 id="h">T</h2><dialog open><p id="n">inner</p></dialog>');
    drag(300, 100, dialog.querySelector('#n')!);
    expect(onPull).not.toHaveBeenCalled();
  });
  it('Reduce Motion: it snaps back with no animation', () => {
    reduce = true;
    const { dialog, drag } = setup();
    drag(160, 900);
    expect(dialog.style.transition).toBe('');
    expect(dialog.style.transform).toBe('');
  });
  it('without Reduce Motion the spring back is animated', () => {
    const { dialog, drag } = setup();
    drag(160, 900);
    expect(dialog.style.transition).toContain('transform');
  });
});
