// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FitName } from './fit-name';

// The calendar's days broke workout names mid-word at iPad widths. Names break between words only, and a word wider than its
// day shrinks the name until it fits. jsdom has no layout, so the widths are faked: a 80 px day, a word 8 em wide.
function fakeLayout(column: number, wordEm: number) {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(column);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return Math.max(column, Math.round(wordEm * (parseFloat(this.style.fontSize) || 13)));
  });
}
let root: Root | null = null;
const nameSize = (column: number, wordEm: number) => {
  fakeLayout(column, wordEm);
  const host = document.createElement('div');
  root = createRoot(host);
  act(() => root!.render(createElement(FitName, { className: 'n', name: 'Stretching' })));
  return (host.firstChild as HTMLElement).style.fontSize;
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => {
  act(() => root?.unmount());
  vi.restoreAllMocks();
});

describe('a workout name in a calendar day', () => {
  it('keeps its size when every word fits', () => {
    expect(nameSize(120, 8)).toBe('');
  });
  it('shrinks until its widest word fits the day', () => {
    const size = parseFloat(nameSize(80, 8));
    expect(size).toBeLessThanOrEqual(10);
    expect(size).toBeGreaterThan(9);
  });
  it('never goes under 11 px, however long the word', () => {
    expect(nameSize(40, 12)).toBe('11.0px');
  });
  it('is left alone while the strip has no names (phone)', () => {
    expect(nameSize(0, 8)).toBe('');
  });
  it.each([
    ['tileName', '1 week'],
    ['cellName', '2 weeks, 4 weeks, Month'],
  ])('.%s (%s) breaks between words only, cuts a too-long word with "…" and keeps at most 3 lines', (name) => {
    const css = readFileSync(join(__dirname, 'training-calendar.module.css'), 'utf8');
    const rule = new RegExp(`\\.${name} \\{ display: -webkit-box;([^}]*)\\}`).exec(css)?.[1] ?? '';
    for (const part of ['overflow-wrap: normal', 'align-self: stretch', 'overflow: hidden', 'text-overflow: ellipsis', '-webkit-line-clamp: 3', '-webkit-box-orient: vertical']) {
      expect(rule).toContain(part);
    }
    expect(rule).not.toMatch(/anywhere|break-all|break-word/);
  });
});
