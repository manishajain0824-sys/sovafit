// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const save = vi.fn<(on: boolean) => Promise<unknown>>();
const applySharing = vi.fn<(on: boolean) => void>();
vi.mock('./actions', () => ({ setShareUsage: (on: boolean) => save(on) }));
vi.mock('@/lib/analytics/client', () => ({ setUsageSharing: (on: boolean) => applySharing(on) }));

import { PrivacyCard, SHARE_USAGE_HELP, SHARE_USAGE_LABEL } from './privacy-card';

describe('Profile › Privacy (usage statistics)', () => {
  it('shows the switch with its explanation, on when the coach never changed it', () => {
    const html = renderToStaticMarkup(<PrivacyCard initialShareUsage />);
    expect(html).toContain('>Privacy</h2>');
    expect(html).toContain(SHARE_USAGE_LABEL);
    expect(html).toContain(SHARE_USAGE_HELP);
    expect(html).toMatch(/<button[^>]*role="switch"[^>]*aria-checked="true"/);
    expect(renderToStaticMarkup(<PrivacyCard initialShareUsage={false} />)).toMatch(/aria-checked="false"/);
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
    applySharing.mockReset();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  const sw = () => host.querySelector<HTMLButtonElement>('[role="switch"]')!;
  const tap = () =>
    act(() => {
      sw().click();
      return Promise.resolve();
    });

  it('switching off saves for the account and stops analytics in this browser', async () => {
    save.mockResolvedValue({ ok: true, on: false });
    act(() => root.render(<PrivacyCard initialShareUsage />));
    await tap();
    expect(save).toHaveBeenCalledWith(false);
    expect(applySharing).toHaveBeenCalledWith(false);
    expect(sw().getAttribute('aria-checked')).toBe('false');
    expect(host.textContent).toContain('Saved');
  });

  it('a failed save puts the switch back, says so and leaves analytics as it was', async () => {
    save.mockResolvedValue({ ok: false, code: 'save_failed' });
    act(() => root.render(<PrivacyCard initialShareUsage />));
    await tap();
    expect(sw().getAttribute('aria-checked')).toBe('true');
    expect(applySharing).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Couldn't save");
  });

  it('ignores a second tap while saving', async () => {
    let resolve: (v: unknown) => void = () => {};
    save.mockReturnValue(new Promise((r) => (resolve = r)));
    act(() => root.render(<PrivacyCard initialShareUsage />));
    await act(() => {
      sw().click();
      sw().click();
      return Promise.resolve();
    });
    expect(save).toHaveBeenCalledTimes(1);
    await act(() => {
      resolve({ ok: true, on: false });
      return Promise.resolve();
    });
    expect(applySharing).toHaveBeenCalledOnce();
  });
});
