// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const save = vi.fn<(input: unknown) => Promise<unknown>>();
vi.mock('./actions', () => ({ saveAutomation: (i: unknown) => save(i) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/page-refresh', () => ({ useAfterAction: () => () => Promise.resolve() }));

import { AutomationsView } from './automations-view';
import type { RunRow, SettingRow } from '@/lib/automations';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const clients = [{ id: CLIENT, name: 'Vera Kim' }];
const run = (over: Partial<RunRow>): RunRow => ({ id: 'r1', key: 'checkin', status: 'delivered', reason: null, title: 'x', createdAt: '2026-12-14T09:00:00Z', clientId: CLIENT, ...over });

describe('Automations page', () => {
  it('starts with every automation off, one switch each, with labels', () => {
    const html = renderToStaticMarkup(<AutomationsView clients={clients} clientId={null} rows={[]} runs={[]} />);
    const switches = html.match(/role="switch"[^>]*aria-checked="(true|false)"/g) ?? [];
    expect(switches).toHaveLength(4);
    expect(switches.every((s) => s.includes('aria-checked="false"'))).toBe(true);
    expect(html).toContain('Nothing is sent to everyone at once');
    expect(html).toContain('Nothing yet.');
  });
  it('shows a saved setting as on, and the client scope note', () => {
    const rows: SettingRow[] = [{ clientId: null, key: 'rescan', enabled: true, params: { weeks: 6, push: false }, wording: null }];
    const html = renderToStaticMarkup(<AutomationsView clients={clients} clientId={CLIENT} rows={rows} runs={[]} />);
    expect(html).toContain('Only Vera Kim');
    expect(html).toContain('Using your All my clients setting (on)');
    expect(html).toMatch(/value="6"/);
  });
  it('previews a client row field by field: own, else all-clients, else built-in', () => {
    const own: SettingRow = { clientId: CLIENT, key: 'rescan', enabled: true, params: { push: true }, wording: null };
    const all: SettingRow = { clientId: null, key: 'rescan', enabled: false, params: { weeks: 6, push: false }, wording: { title: 'All title', body: 'All body text' } };
    const html = renderToStaticMarkup(<AutomationsView clients={clients} clientId={CLIENT} rows={[own, all]} runs={[]} />);
    expect(html).toMatch(/value="6"/);
    expect(html).toContain('All title');
    expect(html).toContain('All body text');
  });
  it('lists history with a word for every status', () => {
    const html = renderToStaticMarkup(
      <AutomationsView
        clients={clients}
        clientId={null}
        rows={[]}
        runs={[run({}), run({ id: 'r2', status: 'cancelled', reason: 'submitted' }), run({ id: 'r3', status: 'skipped', reason: 'quiet_hours' })]}
      />,
    );
    expect(html).toContain('Delivered');
    expect(html).toContain('Cancelled: they already sent it');
    expect(html).toContain('Not sent: quiet hours');
    expect(html).toContain('Vera Kim');
  });
});

describe('interaction', () => {
  it('resets a client to the all-clients setting and shows it', async () => {
    const own: SettingRow = { clientId: CLIENT, key: 'rescan', enabled: true, params: { weeks: 9, push: false }, wording: null };
    const all: SettingRow = { clientId: null, key: 'rescan', enabled: false, params: { weeks: 6, push: false }, wording: null };
    save.mockResolvedValue({ ok: true });
    const h = document.createElement('div');
    document.body.append(h);
    const r = createRoot(h);
    act(() => r.render(<AutomationsView clients={clients} clientId={CLIENT} rows={[own, all]} runs={[]} />));
    const card = h.querySelector<HTMLElement>('[data-automation="rescan"]')!;
    const btn = [...card.querySelectorAll('button')].find((b) => b.textContent === 'Use All my clients setting')!;
    await act(() => Promise.resolve(btn.click()));
    expect(card.textContent).toContain('Using your All my clients setting (off)');
    expect(card.textContent).not.toContain('Use All my clients setting');
    expect(card.querySelector<HTMLInputElement>('input[type="number"]')!.value).toBe('6');
    act(() => r.unmount());
    h.remove();
  });

  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    save.mockReset();
    save.mockResolvedValue({ ok: true });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root.render(<AutomationsView clients={clients} clientId={null} rows={[]} runs={[]} />));
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('the switch saves enabled with the default numbers, for all clients', async () => {
    const sw = host.querySelector<HTMLButtonElement>('[data-testid="switch-quiet_week"]')!;
    await act(() => Promise.resolve(sw.click()));
    expect(save).toHaveBeenCalledWith({ clientId: null, key: 'quiet_week', enabled: true, params: { days: 5, push: false }, wording: null });
    expect(sw.getAttribute('aria-checked')).toBe('true');
  });

  it('a banned word shows the error, names the word and blocks Save', () => {
    const card = host.querySelector<HTMLElement>('[data-automation="missed_session"]')!;
    const edit = [...card.querySelectorAll('button')].find((b) => b.textContent === 'Edit message')!;
    act(() => edit.click());
    const body = card.querySelector<HTMLTextAreaElement>('textarea')!;
    const set = (v: string) => Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(body, v); // eslint-disable-line @typescript-eslint/unbound-method -- React ignores a plain .value assignment
    act(() => {
      set('Do not be lazy about it');
      body.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const err = card.querySelector('[data-wording-error]')!;
    expect(err.textContent).toContain('"lazy"');
    const saveBtn = [...card.querySelectorAll('button')].find((b) => b.textContent === 'Save changes')!;
    expect(saveBtn.getAttribute('aria-disabled')).toBe('true');
    act(() => saveBtn.click());
    expect(save).not.toHaveBeenCalled();
  });

  it('a database refusal shows its message and keeps the switch as it was', async () => {
    save.mockResolvedValue({ ok: false, code: 'automation_save_failed' });
    const sw = host.querySelector<HTMLButtonElement>('[data-testid="switch-rescan"]')!;
    await act(() => Promise.resolve(sw.click()));
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(host.querySelector('[data-error-code="automation_save_failed"]')).not.toBeNull();
  });
});
