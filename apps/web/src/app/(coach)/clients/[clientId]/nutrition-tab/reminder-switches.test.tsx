// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const save = vi.fn<(input: unknown) => Promise<unknown>>();
vi.mock('../../../automations/actions', () => ({ saveAutomation: (i: unknown) => save(i) }));
vi.mock('./week-plan-actions', () => ({ saveWeekPlan: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/page-refresh', () => ({ useAfterAction: () => () => Promise.resolve() }));

import { ReminderSwitches } from './week-plan-editor';

const CLIENT = '11111111-1111-4111-8111-111111111111';
let host: HTMLDivElement;
let root: Root;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => {
  save.mockReset();
  save.mockResolvedValue({ ok: true });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const sw = (label: string) => host.querySelector<HTMLButtonElement>(`button[role="switch"][aria-label="${label}"]`);

describe('Also remind the client the next morning', () => {
  it('is off with no push switch until turned on, then saves for this client only', async () => {
    act(() => root.render(<ReminderSwitches clientId={CLIENT} firstName="Sam" initial={{ enabled: false, push: false, wording: null }} />));
    expect(sw('Also remind the client the next morning')?.getAttribute('aria-checked')).toBe('false');
    expect(sw('Send as a push')).toBeNull();
    await act(async () => { sw('Also remind the client the next morning')!.click(); await Promise.resolve(); });
    expect(save).toHaveBeenCalledWith({ clientId: CLIENT, key: 'missed_session', enabled: true, params: { push: false }, wording: null });
    await act(async () => { sw('Send as a push')!.click(); await Promise.resolve(); });
    expect(save).toHaveBeenLastCalledWith({ clientId: CLIENT, key: 'missed_session', enabled: true, params: { push: true }, wording: null });
  });
  it('sends the current custom wording back unchanged when a switch is tapped', async () => {
    const wording = { title: 'Still on for today?', body: 'Want to move it?' };
    act(() => root.render(<ReminderSwitches clientId={CLIENT} firstName="Sam" initial={{ enabled: false, push: false, wording }} />));
    await act(async () => { sw('Also remind the client the next morning')!.click(); await Promise.resolve(); });
    expect(save).toHaveBeenCalledWith({ clientId: CLIENT, key: 'missed_session', enabled: true, params: { push: false }, wording });
    await act(async () => { sw('Send as a push')!.click(); await Promise.resolve(); });
    expect(save).toHaveBeenLastCalledWith({ clientId: CLIENT, key: 'missed_session', enabled: true, params: { push: true }, wording });
  });
  it('goes back and shows the error when the save fails', async () => {
    save.mockResolvedValue({ ok: false, code: 'automation_save_failed' });
    act(() => root.render(<ReminderSwitches clientId={CLIENT} firstName="Sam" initial={{ enabled: false, push: false, wording: null }} />));
    await act(async () => { sw('Also remind the client the next morning')!.click(); await Promise.resolve(); });
    expect(sw('Also remind the client the next morning')?.getAttribute('aria-checked')).toBe('false');
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
  });
  it('never says "missed" in what the coach reads', () => {
    act(() => root.render(<ReminderSwitches clientId={CLIENT} firstName="Sam" initial={{ enabled: true, push: true, wording: null }} />));
    expect(host.textContent ?? '').not.toMatch(/miss/i);
  });
});
