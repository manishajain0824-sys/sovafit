import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHIPS_HIGHLIGHT_MS, MeasurementChips, focusMeasurementChips } from './measurements-menu';

const chips = (trackingType: Parameters<typeof MeasurementChips>[0]['trackingType']) =>
  renderToStaticMarkup(
    <MeasurementChips id="m1" trackingType={trackingType} exerciseName="Suitcase Carry" onToggle={() => {}} rest onToggleRest={() => {}} />,
  );

describe('measurement chips', () => {
  it('lets a coach change a distance exercise: Weight, Reps, Time, Distance and Rest chips (head coach, 8 Dec 2026)', () => {
    const html = chips('weight_distance');
    for (const name of ['Weight', 'Reps', 'Time', 'Distance', 'Rest']) {
      expect(html).toContain(`aria-label="${name} for Suitcase Carry"`);
    }
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Weight for Suitcase Carry"/);
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Distance for Suitcase Carry"/);
    expect(html).toMatch(/aria-pressed="false"[^>]*aria-label="Time for Suitcase Carry"[^>]*title="Replaces Distance"/);
    expect(html).not.toContain('Weight · Distance');
  });

  it('has an id the ⋯ menu\'s "Change metrics" focuses', () => {
    expect(chips('weight_reps')).toContain('id="m1"');
  });

  it('keeps a cardio exercise locked: its kind as text, and Rest', () => {
    const html = chips('cardio_incline');
    expect(html).toContain('Time · Distance · Incline');
    expect(html).not.toContain('aria-label="Time for Suitcase Carry"');
    expect(html).toContain('aria-label="Rest for Suitcase Carry"');
  });
});

describe('focusMeasurementChips highlight', () => {
  afterEach(() => vi.useRealTimers());
  const setup = (reduce: boolean) => {
    vi.useFakeTimers();
    const group = { scrollIntoView: vi.fn(), removeAttribute: vi.fn(), setAttribute: vi.fn(), offsetWidth: 0, querySelector: () => ({ focus: vi.fn() }) };
    vi.stubGlobal('window', { matchMedia: () => ({ matches: reduce }) });
    vi.stubGlobal('document', { getElementById: () => group });
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => cb());
    return group;
  };

  it('scrolls the row into view, flags it, then clears the flag', () => {
    const g = setup(false);
    focusMeasurementChips('m1');
    vi.advanceTimersByTime(1);
    expect(g.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' });
    expect(g.setAttribute).toHaveBeenCalledWith('data-highlight', '');
    vi.advanceTimersByTime(CHIPS_HIGHLIGHT_MS);
    expect(g.removeAttribute).toHaveBeenLastCalledWith('data-highlight');
    vi.unstubAllGlobals();
  });

  it('a second tap within the window restarts the highlight instead of letting the first timer clear it', () => {
    const g = setup(false);
    focusMeasurementChips('m1');
    vi.advanceTimersByTime(1);
    vi.advanceTimersByTime(1000);
    focusMeasurementChips('m1');
    vi.advanceTimersByTime(1);
    g.removeAttribute.mockClear();
    vi.advanceTimersByTime(CHIPS_HIGHLIGHT_MS - 500);
    expect(g.removeAttribute).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    expect(g.removeAttribute).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('scrolls without smooth motion when the person prefers reduced motion', () => {
    const g = setup(true);
    focusMeasurementChips('m1');
    vi.advanceTimersByTime(1);
    expect(g.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' });
    vi.unstubAllGlobals();
  });
});
