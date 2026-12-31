// @vitest-environment jsdom
import { act } from 'react';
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
});
