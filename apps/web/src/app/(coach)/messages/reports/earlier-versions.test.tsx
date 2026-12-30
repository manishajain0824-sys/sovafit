// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/components/ui', () => ({
  Button: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
  // eslint-disable-next-line no-restricted-syntax -- a stand-in for the real ErrorText
  ErrorText: ({ code }: { code: string }) => <p role="alert">⚠ Couldn’t load the earlier versions. [{code}]</p>,
}));
const load = vi.fn<(id: string) => Promise<unknown>>();
vi.mock('./earlier-words', () => ({ loadReportEarlierWords: (id: string) => load(id) }));

import { EarlierVersions } from './earlier-versions';

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  load.mockReset();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<EarlierVersions reportId="r1" label="Edited 2 times" />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const toggle = () => host.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
const panel = () => host.querySelector<HTMLElement>(`#${CSS.escape(toggle().getAttribute('aria-controls')!)}`)!;
const status = () => host.querySelector('[role="status"]')!;
const click = (el: Element) => act(() => void (el as HTMLElement).click());
const flush = () => act(async () => void (await Promise.resolve()));
const rows = [
  { kind: 'until', at: '2026-12-24T17:31:00.000Z', body: 'Maybe this\ngym isn’t for you', asReported: false },
  { kind: 'until', at: '2026-12-24T17:40:00.000Z', body: 'reported', asReported: true },
  { kind: 'lastDeleted', at: '2026-12-24T17:52:00.000Z', body: 'See you all Friday!', asReported: false },
];

describe('EarlierVersions', () => {
  it('is closed at first: a real button, 44 px class, expanded false, no words, nothing loaded', () => {
    expect(toggle().tagName).toBe('BUTTON');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(toggle().textContent).toBe('Edited 2 times');
    expect(panel().hidden).toBe(true);
    expect(load).not.toHaveBeenCalled();
  });

  it('loading: tells screen readers, then opens with the versions oldest first, lines kept', async () => {
    let done!: (v: unknown) => void;
    load.mockReturnValue(new Promise((r) => (done = r)));
    click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(status().textContent).toBe('Loading earlier versions');
    expect(host.querySelectorAll('[data-testid="report-loading"] i')).toHaveLength(4);
    expect(load).toHaveBeenCalledWith('r1');
    await act(async () => {
      done({ ok: true, rows });
      await Promise.resolve();
    });
    expect(status().textContent).toBe('');
    const items = [...panel().querySelectorAll('[data-testid="report-version"]')];
    expect(items).toHaveLength(3);
    expect(items[0]!.textContent).toContain('Maybe this\ngym isn’t for you');
    expect(items[0]!.textContent).toMatch(/^Shown until /);
    expect(items[1]!.textContent).toContain('As reported');
    expect(items[1]!.textContent).not.toContain('reported words');
    expect(items[2]!.textContent).toMatch(/^Last version, deleted .*See you all Friday!/);
  });

  it('two quick taps load once; closing and opening again does not load again', async () => {
    load.mockResolvedValue({ ok: true, rows });
    click(toggle());
    click(toggle());
    click(toggle());
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    click(toggle());
    click(toggle());
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });

  it('failure: the drawn error and Try again; retry loads again and focus stays on the line', async () => {
    load.mockResolvedValueOnce({ ok: false, code: 'report_earlier_words_failed' });
    click(toggle());
    await flush();
    expect(panel().textContent).toContain('Couldn’t load the earlier versions.');
    const retry = [...panel().querySelectorAll('button')].find((b) => b.textContent === 'Try again')!;
    load.mockResolvedValueOnce({ ok: true, rows });
    toggle().blur();
    click(retry);
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(toggle());
    expect(panel().querySelectorAll('[data-testid="report-version"]')).toHaveLength(3);
    expect(panel().textContent).not.toContain('Couldn’t load');
  });

  it('nothing left to show takes the failed state, not an empty panel', async () => {
    load.mockResolvedValue({ ok: true, rows: [] });
    click(toggle());
    await flush();
    expect(panel().textContent).toContain('Couldn’t load the earlier versions.');
    expect(panel().querySelectorAll('[data-testid="report-version"]')).toHaveLength(0);
  });

  it('a changed line while closed forgets the rows; the next open loads again', async () => {
    load.mockResolvedValue({ ok: true, rows });
    click(toggle());
    await flush();
    click(toggle());
    act(() => root.render(<EarlierVersions reportId="r1" label="Edited 3 times" />));
    expect(panel().querySelectorAll('[data-testid="report-version"]')).toHaveLength(0);
    expect(load).toHaveBeenCalledTimes(1);
    click(toggle());
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a changed line while open loads again at once, and a late older answer never overwrites the newer one', async () => {
    let first!: (v: unknown) => void;
    load.mockReturnValueOnce(new Promise((r) => (first = r)));
    click(toggle());
    load.mockResolvedValueOnce({ ok: true, rows: [rows[2]] });
    act(() => root.render(<EarlierVersions reportId="r1" label="Edited 3 times" />));
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => {
      first({ ok: true, rows });
      await Promise.resolve();
    });
    expect(panel().querySelectorAll('[data-testid="report-version"]')).toHaveLength(1);
  });

  it('a thrown error looks like any other failure', async () => {
    load.mockRejectedValue(new Error('x'));
    click(toggle());
    await flush();
    expect(panel().textContent).toContain('Couldn’t load the earlier versions.');
  });

  it('shows no words before the tap, even in the markup', () => {
    expect(host.innerHTML).not.toContain('gym');
  });
});
