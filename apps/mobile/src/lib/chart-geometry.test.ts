import { describe, expect, it } from 'vitest';
import { calloutBox, leftPadFor, splitPointLabel, textWidth } from './chart-geometry';

describe('textWidth', () => {
  it('grows with the text and the font size', () => {
    expect(textWidth('49.9 mL/kg/min', 12)).toBeGreaterThan(textWidth('50 kg', 12));
    expect(textWidth('50 kg', 13)).toBeGreaterThan(textWidth('50 kg', 12));
  });
});

describe('leftPadFor', () => {
  it('leaves room for a long unit label (the "5 mL/kg/min" cut off on a phone)', () => {
    const pad = leftPadFor(['49.9 mL/kg/min', '45.2 mL/kg/min'], 13, 358);
    expect(pad).toBeGreaterThanOrEqual(textWidth('49.9 mL/kg/min', 13) + 8);
  });
  it('keeps a small pad for short labels', () => {
    expect(leftPadFor(['80 kg'], 12, 640)).toBeLessThan(64);
    expect(leftPadFor(['80 kg'], 12, 640)).toBeGreaterThanOrEqual(40);
  });
  it('never takes more than 40% of a narrow chart', () => {
    expect(leftPadFor(['a very very long label indeed here'], 12, 200)).toBe(80);
  });
});

describe('splitPointLabel', () => {
  it('splits "date: value" into its parts', () => {
    expect(splitPointLabel('6 Dec: 49.9 mL/kg/min')).toEqual({ date: '6 Dec', value: '49.9 mL/kg/min' });
    expect(splitPointLabel('3 Nov: 116.7 kg (100 kg × 5)')).toEqual({ date: '3 Nov', value: '116.7 kg (100 kg × 5)' });
  });
  it('keeps a label without a date as the value', () => {
    expect(splitPointLabel('49.9')).toEqual({ date: '', value: '49.9' });
  });
});

describe('calloutBox', () => {
  const area = { left: 60, right: 340, top: 0 };
  it('sits above the point, centred on it', () => {
    const b = calloutBox({ x: 200, y: 120 }, 80, 40, area);
    expect(b.x).toBe(160);
    expect(b.y + b.height).toBeLessThan(120);
  });
  it('stays inside the chart at either end', () => {
    expect(calloutBox({ x: 62, y: 120 }, 80, 40, area).x).toBe(60);
    const right = calloutBox({ x: 338, y: 120 }, 80, 40, area);
    expect(right.x + right.width).toBe(340);
  });
  it('drops below the point when there is no room above', () => {
    const b = calloutBox({ x: 200, y: 20 }, 80, 40, area);
    expect(b.y).toBeGreaterThan(20);
  });
});
