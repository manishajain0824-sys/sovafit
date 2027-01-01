// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readStatus } from '@/lib/sova/proxy';

const invoke = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: () => ({ functions: { invoke }, from: () => ({}) }) }));
vi.mock('./sova-panel', () => ({
  SOVA_OWL_SMALL: '/sova/sova-96.png',
  SovaPanel: ({ open, onClose }: { open: boolean; onClose: () => void }) =>
    open ? (
      <button type="button" onClick={onClose}>
        Close Sova
      </button>
    ) : null,
}));

import { SovaLauncher } from './sova-launcher';

const WS = '0a000000-0000-4000-8000-000000000001';
const OTHER = '0b000000-0000-4000-8000-000000000002';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  invoke.mockReset();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = async () => {
  await act(async () => {
    root.render(<SovaLauncher userId="u1" workspaceId={WS} />);
    await Promise.resolve();
  });
};

describe('Sova launcher', () => {
  it('off for this coach: nothing drawn', async () => {
    invoke.mockResolvedValue({ data: { on: false }, error: null });
    await render();
    expect(invoke).toHaveBeenCalledWith('assistant-proxy', { method: 'GET' });
    expect(host.innerHTML).toBe('');
  });

  it('on for this coach: the launcher shows', async () => {
    invoke.mockResolvedValue({ data: { on: true, workspaceId: WS }, error: null });
    await render();
    expect(host.querySelector('button[aria-label="Ask Sova"]')).not.toBeNull();
  });

  it('only while on is the page told to leave room for the button', async () => {
    const marked = () => document.documentElement.hasAttribute('data-sova');
    invoke.mockResolvedValue({ data: { on: false }, error: null });
    await render();
    expect(marked()).toBe(false);
    act(() => root.unmount());
    root = createRoot(host);
    invoke.mockResolvedValue({ data: { on: true, workspaceId: WS }, error: null });
    await render();
    expect(marked()).toBe(true);
    act(() => root.unmount());
    expect(marked()).toBe(false);
    root = createRoot(host);
  });

  it('open, the drawer docks beside the page (the page narrows); closed or gone, the page is whole again', async () => {
    invoke.mockResolvedValue({ data: { on: true, workspaceId: WS }, error: null });
    await render();
    const dock = () => document.documentElement.hasAttribute('data-sova-dock');
    expect(dock()).toBe(false);
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Ask Sova"]')!.click());
    expect(dock()).toBe(true);
    act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Close Sova')!.click());
    expect(dock()).toBe(false);
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Ask Sova"]')!.click());
    act(() => root.unmount());
    expect(dock()).toBe(false);
    root = createRoot(host);
  });

  it('the page narrows only through the global rule for wide screens', () => {
    const css = readFileSync(join(__dirname, '../../app/globals.css'), 'utf8');
    expect(css).toMatch(/@media \(min-width: 1024px\) \{\s*html\[data-sova-dock\] body \{ padding-right: 470px; \}/);
  });

  it('a status naming another workspace, or a broken answer, is off', async () => {
    expect(readStatus({ on: true, workspaceId: OTHER }, WS)).toEqual({ on: false });
    expect(readStatus({ on: true }, WS)).toEqual({ on: false });
    expect(readStatus({ on: 'yes', workspaceId: WS }, WS)).toEqual({ on: false });
    expect(readStatus(null, WS)).toEqual({ on: false });
    expect(readStatus({ on: true, workspaceId: WS.toUpperCase() }, WS)).toEqual({ on: true, workspaceId: WS });
    invoke.mockResolvedValue({ data: null, error: new Error('down') });
    await render();
    expect(host.innerHTML).toBe('');
  });
});
