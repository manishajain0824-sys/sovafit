// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const save = vi.fn<(clientId: string, on: boolean) => Promise<unknown>>();
vi.mock('../../settings-actions', () => ({ setClientWorkoutSwap: (clientId: string, on: boolean) => save(clientId, on) }));

import { SWAP_SWITCH_HELP, WorkoutSwapCard, swapSwitchLabel } from './workout-swap-card';

const CLIENT = '11111111-1111-4111-8111-111111111111';

describe('Client › Settings › Training (swap today’s workout)', () => {
  it('names the client and explains what the coach will see (approved mockup copy)', () => {
    expect(swapSwitchLabel('Rushil')).toBe('Let Rushil swap today’s workout or build their own');
    const html = renderToStaticMarkup(<WorkoutSwapCard clientId={CLIENT} firstName="Rushil" initial={false} />);
    expect(html).toContain('>Training</h3>');
    expect(html).toContain('Let Rushil swap today’s workout or build their own');
    expect(html).toContain(SWAP_SWITCH_HELP);
  });

  it('is an accessible switch, off when the client has no setting yet', () => {
    const html = renderToStaticMarkup(<WorkoutSwapCard clientId={CLIENT} firstName="Rushil" initial={false} />);
    expect(html).toMatch(/<button[^>]*role="switch"[^>]*aria-checked="false"/);
    expect(html).toMatch(/aria-labelledby="[^"]+"/);
    expect(html).toMatch(/aria-describedby="[^"]+"/);
    expect(html).not.toMatch(/<button[^>]*disabled/);
    expect(renderToStaticMarkup(<WorkoutSwapCard clientId={CLIENT} firstName="Rushil" initial />)).toMatch(/aria-checked="true"/);
  });
});

describe('saving at once', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    save.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  const sw = () => host.querySelector<HTMLButtonElement>('[role="switch"]')!;

  it('turns on with one tap and says Saved', async () => {
    save.mockResolvedValue({ ok: true, on: true });
    act(() => root.render(<WorkoutSwapCard clientId={CLIENT} firstName="Rushil" initial={false} />));
    await act(() => {
      sw().click();
      return Promise.resolve();
    });
    expect(save).toHaveBeenCalledWith(CLIENT, true);
    expect(sw().getAttribute('aria-checked')).toBe('true');
    expect(host.textContent).toContain('Saved');
  });

  it('puts the switch back and says why when the save fails', async () => {
    save.mockResolvedValue({ ok: false, code: 'client_swap_save_failed' });
    act(() => root.render(<WorkoutSwapCard clientId={CLIENT} firstName="Rushil" initial={false} />));
    await act(() => {
      sw().click();
      return Promise.resolve();
    });
    expect(sw().getAttribute('aria-checked')).toBe('false');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Couldn't change this setting");
  });

  it('ignores a second tap while saving', async () => {
    let resolve: (v: unknown) => void = () => {};
    save.mockReturnValue(new Promise((r) => (resolve = r)));
    act(() => root.render(<WorkoutSwapCard clientId={CLIENT} firstName="Rushil" initial={false} />));
    await act(() => {
      sw().click();
      sw().click();
      return Promise.resolve();
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(sw().getAttribute('aria-busy')).toBe('true');
    await act(() => {
      resolve({ ok: true, on: true });
      return Promise.resolve();
    });
    expect(sw().getAttribute('aria-busy')).toBe('false');
  });
});
