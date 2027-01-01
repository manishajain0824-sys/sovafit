// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { goalAtKcal } from '@caltracker/shared';
import { LevelCard } from './week-plan-level-card';

const base = { calories: 1550, protein: 150, carbs: 140, fat: 45 };
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;

function show(over: Partial<Parameters<typeof LevelCard>[0]> = {}) {
  const onExtra = vi.fn<Parameters<typeof LevelCard>[0]['onExtra']>();
  const onDaily = vi.fn<(kcal: number) => void>();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <LevelCard
        base={base}
        firstName="Sam"
        saved={base}
        dailyEnds={{ min: 900, max: 2750 }}
        onDaily={onDaily}
        range={{ lowest: 1333, highest: 2100 }}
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
  return { onExtra, onDaily };
}
const slider = () => host.querySelector<HTMLElement>('[role="slider"]')!;
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text)!;

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('LevelCard', () => {
  it('the slider says the number and the difference from the daily calories', () => {
    show();
    expect(slider().getAttribute('aria-valuetext')).toBe('1,890 kcal on higher days, 340 above the daily calories');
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
    act(() => button('Set to 1,333').click());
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

  it('every choice keeps the row of the "under" tag, so the chart below never moves', () => {
    for (const carbs of [85, 188]) {
      show({ extra: { protein: 0, carbs, fat: 0 }, group: 'low' });
      expect(host.querySelectorAll('[data-group] [data-under-row]')).toHaveLength(3);
      expect(host.querySelector('[data-group="low"]')!.textContent.includes('under lowest')).toBe(carbs === 188);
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

describe('the daily calories', () => {
  const at = (calories: number) => goalAtKcal(base, calories);
  const text = (sel: string) => host.querySelector(sel)?.textContent ?? '';

  it('is its own choice above higher and lower days; the handle shows the change from the saved number', () => {
    show({ group: 'daily', base: at(1650) });
    expect([...host.querySelectorAll('[data-group]')].map((b) => b.getAttribute('data-group'))).toEqual(['daily', 'high', 'low']);
    expect(slider().textContent).toBe('+100');
    expect(slider().getAttribute('aria-label')).toBe('Daily calories');
    expect(slider().getAttribute('aria-valuetext')).toBe('1,650 kcal daily calories, 100 above the saved number');
    expect(host.textContent).toContain('Every day moves up or down together.');
    expect(host.querySelector('[data-under-minimum], [data-over-highest]')).toBeNull();
  });

  it('keys and pills move the daily calories, not the extra; the ends hold', () => {
    const { onExtra, onDaily } = show({ group: 'daily' });
    act(() => button('+10 kcal').click());
    for (const key of ['ArrowDown', 'PageUp', 'Home', 'End']) act(() => void slider().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
    expect(onDaily.mock.calls.map((c) => c[0])).toEqual([1560, 1540, 1650, 900, 2750]);
    expect(onExtra).not.toHaveBeenCalled();
  });

  it('too low: one alert with the reason and the way back, and a tag on each choice that is under', () => {
    const { onDaily } = show({ group: 'daily', base: at(1248) });
    expect(text('[data-under-minimum]')).toBe(
      'Daily calories are 85 kcal under Sam’s recommended lowest (1,333, from the calculator). Lower days are 221 under. You can still save it. Set to 1,333',
    );
    expect(text('[data-group="daily"]')).toContain('85 under lowest');
    act(() => button('Set to 1,333').click());
    expect(onDaily).toHaveBeenCalledWith(1333);
  });

  it('too high: looks at the daily calories only, never at a single higher day', () => {
    const { onDaily } = show({ group: 'daily', base: at(2250) });
    expect(text('[data-over-highest]')).toBe(
      'Daily calories are 150 kcal over Sam’s recommended highest (2,100). Above it, Sam would gain more than 0.5% of body weight a week. You can still save it. Set to 2,100',
    );
    act(() => button('Set to 2,100').click());
    expect(onDaily).toHaveBeenCalledWith(2100);
    act(() => root.unmount());
    host.remove();
    show({ group: 'daily', base: at(1900) });
    expect(host.querySelector('[data-over-highest]')).toBeNull();
  });

  it('no "too high" when the highest is not known', () => {
    show({ group: 'daily', base: at(2700), range: { lowest: 1333, highest: null } });
    expect(host.querySelector('[data-over-highest]')).toBeNull();
  });

  it('large text on a phone: the pill can shorten to the number and the day names to one letter', () => {
    show({ group: 'daily' });
    expect(host.querySelector('[data-pill-words]')?.textContent).toBe('Daily calories ');
    expect([...host.querySelectorAll('[role="checkbox"]')].map((c) => c.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect([...host.querySelectorAll('[data-day-rest]')].map((c) => c.textContent)).toEqual(['on', 'ue', 'ed', 'hu', 'ri', 'at', 'un']);
  });

  it('Linear: only this choice, plain day names, nothing about higher days', () => {
    show({ linear: true, group: 'daily', highDays: [], onDay: null });
    expect(host.querySelectorAll('[data-group]')).toHaveLength(1);
    expect(host.querySelector('[role="checkbox"]')).toBeNull();
    expect(host.textContent).not.toMatch(/igher day/);
    expect(host.textContent).toContain('MonTueWed');
  });
});

describe('dragging the level', () => {
  /** The card with its level kept, as in the editor, and a chart that sits at `top` on the screen. */
  function drag(group: 'daily' | 'high' | 'low', carbs: number) {
    let top = 100;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top, 84, 260));
    HTMLElement.prototype.setPointerCapture = () => {};
    function Kept() {
      const [extra, setExtra] = useState({ protein: 0, carbs, fat: 0 });
      const [kcal, setKcal] = useState(base.calories);
      return (
        <LevelCard base={goalAtKcal(base, kcal)} saved={base} dailyEnds={{ min: 900, max: 2750 }} onDaily={setKcal} firstName="Sam" range={{ lowest: 1333, highest: 2100 }} extra={extra} ratio={{ protein: 0, carbs: 1, fat: 0 }} highDays={[6, 7]} higherCount={2} limitDays={2} group={group} onGroup={() => {}}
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

  it('daily calories follow the distance moved, stop at the ends and come back exactly', () => {
    const d = drag('daily', 85);
    d.send('pointerdown', 200);
    d.send('pointermove', 190);
    const up = d.now();
    expect(up).toBeGreaterThan(1550);
    expect(up).toBeLessThan(1700);
    d.moveChart(140);
    d.send('pointermove', 189);
    expect(d.now() - up).toBeGreaterThan(0);
    expect(d.now() - up).toBeLessThan(20);
    d.send('pointermove', -2000);
    expect(d.now()).toBe(2750);
    d.send('pointermove', 2000);
    expect(d.now()).toBe(900);
    d.send('pointermove', 200);
    expect(d.now()).toBe(1550);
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
