// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LevelCard } from './week-plan-level-card';

const base = { calories: 1550, protein: 150, carbs: 140, fat: 45 };
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;

function show(over: Partial<Parameters<typeof LevelCard>[0]> = {}) {
  const onExtra = vi.fn<Parameters<typeof LevelCard>[0]['onExtra']>();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <LevelCard
        base={base}
        firstName="Sam"
        floor={1333}
        extra={{ protein: 0, carbs: 85, fat: 0 }}
        ratio={{ protein: 0, carbs: 1, fat: 0 }}
        highDays={[6, 7]}
        higherCount={2}
        limitDays={2}
        group="high"
        onGroup={() => {}}
        onExtra={onExtra}
        onDay={() => {}}
        chips={() => ({ pressed: false, disabled: false, label: 'day' })}
        chipsLabel="Higher days"
        tag={null}
        modes={null}
        editing={false}
        onEditing={() => {}}
        grams={null}
        {...over}
      />,
    ),
  );
  return { onExtra };
}
const slider = () => host.querySelector<HTMLElement>('[role="slider"]')!;
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text)!;

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('LevelCard', () => {
  it('the slider says the number and the difference from the goal', () => {
    show();
    expect(slider().getAttribute('aria-valuetext')).toBe('1,890 kcal on higher days, 340 above goal');
  });

  it('arrow keys and the pills move about 10 kcal', () => {
    const { onExtra } = show();
    act(() => void slider().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })));
    act(() => button('−10 kcal').click());
    expect(onExtra.mock.calls[0]![0].carbs).toBeGreaterThan(85);
    expect(onExtra.mock.calls[1]![0].carbs).toBeLessThan(85);
  });

  it('under the recommended lowest warns, never blocks, and offers the way back', () => {
    const { onExtra } = show({ extra: { protein: 0, carbs: 188, fat: 0 }, group: 'low' });
    expect(host.querySelector('[data-under-minimum]')?.textContent).toContain('You can still save it.');
    act(() => button('Back to 1,333').click());
    expect(onExtra).toHaveBeenCalled();
  });

  it('nothing is warned while every day is at or above it', () => {
    show();
    expect(host.querySelector('[data-under-minimum]')).toBeNull();
  });

  it('chips are not tappable when the days follow the schedule', () => {
    show({ onDay: null });
    expect([...host.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')].every((c) => c.disabled)).toBe(true);
  });

  it('both cards keep the row of the "under" tag, so the chart below never moves', () => {
    for (const carbs of [85, 188]) {
      show({ extra: { protein: 0, carbs, fat: 0 }, group: 'low' });
      expect(host.querySelectorAll('[data-group] [data-under-row]')).toHaveLength(2);
      expect(host.querySelector('[data-group="low"]')!.textContent!.includes('under 1,333')).toBe(carbs === 188);
      act(() => root.unmount());
      host.remove();
    }
    show();
  });

  it('the error sits below the chart', () => {
    show({ error: <p id="err">Add some extra</p> });
    const plot = host.querySelector('[data-level-bars]')!;
    expect(plot.compareDocumentPosition(host.querySelector('#err')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('dragging the level', () => {
  /** The card with its level kept, as in the editor, and a chart that sits at `top` on the screen. */
  function drag(group: 'high' | 'low', carbs: number) {
    let top = 100;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top, 84, 260));
    HTMLElement.prototype.setPointerCapture = () => {};
    function Kept() {
      const [extra, setExtra] = useState({ protein: 0, carbs, fat: 0 });
      return (
        <LevelCard base={base} firstName="Sam" floor={1333} extra={extra} ratio={{ protein: 0, carbs: 1, fat: 0 }} highDays={[6, 7]} higherCount={2} limitDays={2} group={group} onGroup={() => {}}
          onExtra={setExtra} onDay={null} chips={() => ({ pressed: false, disabled: false, label: 'day' })} chipsLabel="Higher days" tag={null} modes={null} editing={false} onEditing={() => {}} grams={null} />
      );
    }
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root.render(<Kept />));
    const send = (type: string, clientY: number, pointerId = 1) =>
      act(() => void slider().dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientY, pointerId })));
    const now = () => Number(slider().getAttribute('aria-valuenow'));
    return { send, now, moveChart: (to: number) => void (top = to) };
  }
  afterEach(() => vi.restoreAllMocks());

  it('a tap that does not move changes nothing, wherever on the handle it lands', () => {
    const d = drag('low', 85.3);
    const start = d.now();
    d.send('pointerdown', 187);
    d.send('pointermove', 187);
    d.send('pointerup', 187);
    expect(d.now()).toBe(start);
  });

  it('the number follows the distance moved, not where the chart is', () => {
    const d = drag('low', 85);
    d.send('pointerdown', 200);
    d.send('pointermove', 210);
    const before = d.now();
    d.moveChart(125);
    d.send('pointermove', 211);
    expect(before - d.now()).toBeGreaterThanOrEqual(0);
    expect(before - d.now()).toBeLessThan(30);
    d.moveChart(100);
    d.send('pointermove', 200);
    expect(d.now()).toBe(1414);
  });

  it('a second finger does not take over the drag', () => {
    const d = drag('high', 85);
    d.send('pointerdown', 200);
    d.send('pointermove', 190);
    const at = d.now();
    d.send('pointerdown', 260, 2);
    d.send('pointermove', 300, 2);
    d.send('pointermove', 190);
    expect(d.now()).toBe(at);
  });
});
