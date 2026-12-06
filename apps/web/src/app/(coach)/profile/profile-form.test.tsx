// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProfileInput } from '@caltracker/shared';

const save = vi.fn<(input: ProfileInput) => Promise<unknown>>();
vi.mock('./actions', () => ({ saveProfile: (input: ProfileInput) => save(input) }));
vi.mock('@/lib/use-unsaved-guard', () => ({ useUnsavedGuard: () => ({ prompt: null }) }));
vi.mock('@/components/reload-button', () => ({ ReloadButton: () => null }));

import { ProfileForm } from './profile-form';

// jsdom has no ResizeObserver (the phone action bar measures itself).
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const base = { firstName: 'Sam', lastName: 'Lee', businessName: 'Gym', bio: '' };

describe('Profile › Weight and Distance', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    save.mockReset();
    save.mockResolvedValue({ ok: true });
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const select = (label: string) =>
    [...host.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!.querySelector('select')!;
  const choose = (label: string, value: string) =>
    act(() => {
      const el = select(label);
      // React tracks the value itself: set it through the prototype so the change event is seen.
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
  const submit = () =>
    act(async () => {
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

  it('a coach who never chose a distance: Distance follows Weight, and saving does not pin one', async () => {
    act(() => root.render(<ProfileForm email="c@x.test" initial={{ ...base, units: 'lb', distanceUnit: null }} />));
    expect(select('Distance').value).toBe('mi');
    choose('Weight', 'kg');
    expect(select('Distance').value).toBe('km');
    await submit();
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0]![0]).toMatchObject({ units: 'kg', distanceUnit: null });
  });

  it('picking a distance saves it as the coach\'s choice, apart from Weight', async () => {
    act(() => root.render(<ProfileForm email="c@x.test" initial={{ ...base, units: 'lb', distanceUnit: null }} />));
    choose('Distance', 'km');
    choose('Weight', 'kg');
    choose('Weight', 'lb');
    expect(select('Distance').value).toBe('km');
    await submit();
    expect(save.mock.calls[0]![0]).toMatchObject({ units: 'lb', distanceUnit: 'km' });
  });

  it('a saved choice stays put when Weight changes', () => {
    act(() => root.render(<ProfileForm email="c@x.test" initial={{ ...base, units: 'kg', distanceUnit: 'mi' }} />));
    choose('Weight', 'lb');
    choose('Weight', 'kg');
    expect(select('Distance').value).toBe('mi');
  });
});
