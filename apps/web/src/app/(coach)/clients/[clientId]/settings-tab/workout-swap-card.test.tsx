// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const save = vi.fn<(clientId: string, on: boolean) => Promise<unknown>>();
const saveAll = vi.fn<(on: boolean, newClients: boolean) => Promise<unknown>>();
vi.mock('../settings-actions', () => ({
  setClientWorkoutSwap: (clientId: string, on: boolean) => save(clientId, on),
  setWorkoutSwapForAll: (on: boolean, newClients: boolean) => saveAll(on, newClients),
  countWorkspaceClients: () => Promise.resolve(24),
}));

import { SWAP_SWITCH_LABEL, SwapForAllDialog, WorkoutSwapCard, swapSwitchHelp } from './workout-swap-card';

const CLIENT = '11111111-1111-4111-8111-111111111111';

describe('Client › Settings › Training (workout swap)', () => {
  it('says what on and off mean, with the client’s name (mockup copy)', () => {
    expect(swapSwitchHelp('Client A')).toBe(
      'On: Client A can swap today’s workout for any workout in their program. Off: they can only swap on days where you added alternates.',
    );
    const html = renderToStaticMarkup(<WorkoutSwapCard clientId={CLIENT} firstName="Client A" initial={false} />);
    expect(html).toContain('>Training</h3>');
    expect(html).toContain(SWAP_SWITCH_LABEL);
    expect(html).toContain('Apply to all clients…');
  });

  it('is an accessible switch, off when the client has no setting yet', () => {
    const html = renderToStaticMarkup(<WorkoutSwapCard clientId={CLIENT} firstName="Client A" initial={false} />);
    expect(html).toMatch(/<button[^>]*role="switch"[^>]*aria-checked="false"/);
    expect(html).toMatch(/aria-labelledby="[^"]+"/);
    expect(html).toMatch(/aria-describedby="[^"]+"/);
    expect(html).not.toMatch(/<button[^>]*disabled/);
    expect(renderToStaticMarkup(<WorkoutSwapCard clientId={CLIENT} firstName="Client A" initial />)).toMatch(/aria-checked="true"/);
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
    act(() => root.render(<WorkoutSwapCard clientId={CLIENT} firstName="Client A" initial={false} />));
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
    act(() => root.render(<WorkoutSwapCard clientId={CLIENT} firstName="Client A" initial={false} />));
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
    act(() => root.render(<WorkoutSwapCard clientId={CLIENT} firstName="Client A" initial={false} />));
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

describe('Apply to all clients', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    saveAll.mockReset();
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('applies the chosen setting to every client, and to new clients by default', async () => {
    saveAll.mockResolvedValue({ ok: true, on: false, clients: 24 });
    const applied = vi.fn();
    await act(async () => {
      root.render(<SwapForAllDialog initialOn onClose={() => {}} onApplied={applied} />);
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain('Applies to your 24 clients.');
    // A swap is for today only, never for another day.
    expect(document.body.textContent).toContain('Today’s workout for any workout in their program');
    expect(document.body.textContent).not.toContain('any day');
    const radios = [...document.body.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((r) => r.checked)).toEqual([true, false]);
    await act(async () => {
      radios[1]!.click();
      document.body.querySelector<HTMLButtonElement>('[data-testid="workout-swap-all-apply"]')!.click();
      await Promise.resolve();
    });
    expect(saveAll).toHaveBeenCalledWith(false, true);
    expect(applied).toHaveBeenCalledWith(false, 24);
  });
});
