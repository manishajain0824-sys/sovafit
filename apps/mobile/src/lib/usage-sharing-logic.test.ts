import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { formatShareUsage, parseShareUsage, shareUsageKey, syncUsageSharing, type UsageSharingDeps } from './usage-sharing-logic';
import { keysToForget } from './device-cache-keys';

const source = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8');

function deps(over: Partial<UsageSharingDeps> & { stored?: Record<string, string> } = {}) {
  const stored: Record<string, string> = { ...over.stored };
  const applied: boolean[] = [];
  const d: UsageSharingDeps = {
    getItem: (k) => Promise.resolve(stored[k] ?? null),
    setItem: (k, v) => {
      stored[k] = v;
      return Promise.resolve();
    },
    fetchRemote: () => Promise.resolve(true),
    apply: (on) => applied.push(on),
    ...over,
  };
  return { d, stored, applied };
}

describe('the phone copy', () => {
  it('reads and writes on/off, anything else is unknown', () => {
    expect(parseShareUsage('on')).toBe(true);
    expect(parseShareUsage('off')).toBe(false);
    for (const raw of [null, undefined, '', 'true', 'x']) expect(parseShareUsage(raw)).toBeNull();
    expect(formatShareUsage(true)).toBe('on');
    expect(formatShareUsage(false)).toBe('off');
  });

  it('is an account key, forgotten on Sign out', () => {
    expect(keysToForget([shareUsageKey('u1')])).toEqual(['caltracker.shareUsage.u1']);
  });
});

describe('syncUsageSharing', () => {
  it('switched off in the account (maybe on the website): analytics stop and the phone remembers', async () => {
    const { d, stored, applied } = deps({ fetchRemote: () => Promise.resolve(false) });
    await expect(syncUsageSharing('u1', d)).resolves.toBe(false);
    expect(applied).toEqual([false]);
    expect(stored[shareUsageKey('u1')]).toBe('off');
  });

  it('applies the phone copy at once, before the network answers', async () => {
    let answer: (on: boolean) => void = () => {};
    const { d, applied } = deps({ stored: { [shareUsageKey('u1')]: 'off' }, fetchRemote: () => new Promise((r) => (answer = r)) });
    const done = syncUsageSharing('u1', d);
    await vi.waitFor(() => expect(applied).toEqual([false]));
    answer(true);
    await expect(done).resolves.toBe(true);
    expect(applied).toEqual([false, true]);
  });

  it('the same answer twice is applied once', async () => {
    const { d, applied } = deps({ stored: { [shareUsageKey('u1')]: 'on' }, fetchRemote: () => Promise.resolve(true) });
    await syncUsageSharing('u1', d);
    expect(applied).toEqual([true]);
  });

  it('offline: keeps the phone copy; with none, changes nothing', async () => {
    const offline = () => Promise.reject(new Error('offline'));
    const withCopy = deps({ stored: { [shareUsageKey('u1')]: 'off' }, fetchRemote: offline });
    await expect(syncUsageSharing('u1', withCopy.d)).resolves.toBe(false);
    expect(withCopy.applied).toEqual([false]);
    const without = deps({ fetchRemote: offline });
    await expect(syncUsageSharing('u1', without.d)).resolves.toBeNull();
    expect(without.applied).toEqual([]);
  });

  it('never throws when storage fails', async () => {
    const { d, applied } = deps({
      getItem: () => Promise.reject(new Error('disk')),
      setItem: () => Promise.reject(new Error('disk')),
      fetchRemote: () => Promise.resolve(false),
    });
    await expect(syncUsageSharing('u1', d)).resolves.toBe(false);
    expect(applied).toEqual([false]);
  });
});

// No component renderer runs under vitest here, so these check the screens wire the tested pieces in.
describe('wiring', () => {
  it('Profile has the switch, in its own Privacy group', () => {
    const settings = source('app/(app)/settings.tsx');
    expect(settings).toContain('<SettingsGroup title="Privacy">');
    expect(settings).toContain('<ShareUsageSwitch />');
    expect(settings).toContain("'Share anonymous usage statistics'");
    expect(settings).toContain('useShareUsage()');
  });

  it('analytics read the switch at sign-in before naming the person', () => {
    const provider = source('lib/analytics/provider.tsx');
    expect(provider).toMatch(/applyUsageSharingFor\(user\.id\)\.finally\(\(\) => \{\s*if \(alive\) identifyPerson\(person\);/);
  });
});
