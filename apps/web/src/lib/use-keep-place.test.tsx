// @vitest-environment jsdom
import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useKeepPlace } from './use-keep-place';

let top = 100; // where the row is drawn now
let rowShown = true;
let ui: { hold: () => void; setMarks: (n: number) => void; setSave: (n: number) => void };
const scrollBy = vi.fn();

function Screen() {
  const [marks, setMarks] = useState(0);
  const [save, setSave] = useState(0);
  const holdPlace = useKeepPlace(marks, null);
  useEffect(() => {
    ui = { hold: () => holdPlace('a|over'), setMarks, setSave };
  }, [holdPlace]);
  return <ul data-save={save}>{rowShown ? <li data-place-key="a|over" /> : null}</ul>;
}

let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  top = 100;
  rowShown = true;
  scrollBy.mockReset();
  document.documentElement.scrollBy = scrollBy as typeof document.documentElement.scrollBy;
  vi.spyOn(HTMLLIElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top, bottom: top + 50, height: 50, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }));
  const box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  act(() => root.render(<Screen />));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('useKeepPlace', () => {
  it('scrolls by how far the row moved, once, when the tap is drawn', () => {
    act(() => { ui.hold(); top = 246; ui.setMarks(1); });
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 146, behavior: 'instant' });
    top = 400;
    act(() => ui.setMarks(2));
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });
  it('a save or refresh render never scrolls, even with a place still held', () => {
    act(() => ui.hold());
    top = 300;
    act(() => ui.setSave(1));
    expect(scrollBy).not.toHaveBeenCalled();
  });
  it('drops the place at the tap’s own change even when the held row is gone, so nothing later uses it', () => {
    act(() => { ui.hold(); rowShown = false; ui.setMarks(1); });
    rowShown = true;
    top = 300;
    act(() => ui.setMarks(2));
    expect(scrollBy).not.toHaveBeenCalled();
  });
});
