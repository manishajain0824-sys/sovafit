// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readStatus } from '@/lib/sova/proxy';

const invoke = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: () => ({ functions: { invoke }, from: () => ({}) }) }));
vi.mock('./sova-panel', () => ({ SOVA_OWL_SMALL: '/sova/sova-96.png', SovaPanel: () => null }));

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
  vi.unstubAllEnvs();
});

const render = async () => {
  await act(async () => {
    root.render(<SovaLauncher userId="u1" workspaceId={WS} />);
    await Promise.resolve();
  });
};

describe('Sova launcher', () => {
  it('Sova off at build time: no request and nothing drawn', async () => {
    vi.stubEnv('NEXT_PUBLIC_SOVA', '');
    await render();
    expect(invoke).not.toHaveBeenCalled();
    expect(host.innerHTML).toBe('');
  });

  it('on at build time but off for this coach: nothing drawn', async () => {
    vi.stubEnv('NEXT_PUBLIC_SOVA', 'on');
    invoke.mockResolvedValue({ data: { on: false }, error: null });
    await render();
    expect(invoke).toHaveBeenCalledWith('assistant-proxy', { method: 'GET' });
    expect(host.innerHTML).toBe('');
  });

  it('on for this coach: the launcher shows', async () => {
    vi.stubEnv('NEXT_PUBLIC_SOVA', 'on');
    invoke.mockResolvedValue({ data: { on: true, workspaceId: WS }, error: null });
    await render();
    expect(host.querySelector('button[aria-label="Ask Sova"]')).not.toBeNull();
  });

  it('a status naming another workspace, or a broken answer, is off', async () => {
    expect(readStatus({ on: true, workspaceId: OTHER }, WS)).toEqual({ on: false });
    expect(readStatus({ on: true }, WS)).toEqual({ on: false });
    expect(readStatus({ on: 'yes', workspaceId: WS }, WS)).toEqual({ on: false });
    expect(readStatus(null, WS)).toEqual({ on: false });
    expect(readStatus({ on: true, workspaceId: WS.toUpperCase() }, WS)).toEqual({ on: true, workspaceId: WS });
    vi.stubEnv('NEXT_PUBLIC_SOVA', 'on');
    invoke.mockResolvedValue({ data: null, error: new Error('down') });
    await render();
    expect(host.innerHTML).toBe('');
  });
});
