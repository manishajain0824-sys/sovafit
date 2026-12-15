import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  platform: { OS: String('ios') },
  setNotificationCategoryAsync: vi.fn<(id: string, actions: unknown[], opts: unknown) => Promise<object>>(() => Promise.resolve({})),
}));
vi.mock('expo-notifications', () => ({ setNotificationCategoryAsync: h.setNotificationCategoryAsync }));
vi.mock('react-native', () => ({ Platform: h.platform }));

beforeEach(() => {
  vi.resetModules();
  h.setNotificationCategoryAsync.mockClear();
});

describe('ensurePushCategories', () => {
  it('iOS: registers the message category with the hidden-preview placeholder once', async () => {
    h.platform.OS = 'ios';
    const { ensurePushCategories } = await import('./push-categories');
    await ensurePushCategories();
    await ensurePushCategories();
    expect(h.setNotificationCategoryAsync).toHaveBeenCalledTimes(1);
    expect(h.setNotificationCategoryAsync).toHaveBeenCalledWith('message', [], { previewPlaceholder: 'Your coach sent you a message.' });
  });

  it('Android: does nothing', async () => {
    h.platform.OS = 'android';
    const { ensurePushCategories } = await import('./push-categories');
    await ensurePushCategories();
    expect(h.setNotificationCategoryAsync).not.toHaveBeenCalled();
  });

  it('a failure is swallowed and retried next time', async () => {
    h.platform.OS = 'ios';
    h.setNotificationCategoryAsync.mockRejectedValueOnce(new Error('boom'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { ensurePushCategories } = await import('./push-categories');
    await ensurePushCategories();
    await ensurePushCategories();
    expect(h.setNotificationCategoryAsync).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
