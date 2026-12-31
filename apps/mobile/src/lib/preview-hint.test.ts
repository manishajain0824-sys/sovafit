import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  platform: { OS: String('ios') },
  openSettings: vi.fn(() => Promise.resolve()),
  sendIntent: vi.fn<(action: string) => Promise<void>>(() => Promise.resolve()),
}));
vi.mock('react-native', () => ({ Platform: h.platform, Linking: { openSettings: h.openSettings, sendIntent: h.sendIntent } }));

beforeEach(() => {
  vi.resetModules();
  h.openSettings.mockClear();
  h.sendIntent.mockClear();
});

async function load(os: string) {
  h.platform.OS = os;
  return import('./preview-hint');
}

describe('preview hint', () => {
  it('iOS: keeps the Show Previews wording and opens the app page in iPhone Settings', async () => {
    const { PREVIEW_HINT, openPreviewSettings } = await load('ios');
    expect(PREVIEW_HINT).toBe('To hide message text on the lock screen, set Show Previews to When Unlocked in iOS Settings > Notifications > Sovafit.');
    await openPreviewSettings();
    expect(h.openSettings).toHaveBeenCalledTimes(1);
    expect(h.sendIntent).not.toHaveBeenCalled();
  });

  it('Android: names the lock screen setting, with no iOS words', async () => {
    const { PREVIEW_HINT } = await load('android');
    expect(PREVIEW_HINT).toBe("To hide message text on the lock screen, turn off sensitive notifications on the lock screen in your phone's Settings.");
  });

  it('Android: opens the phone notification settings', async () => {
    const { openPreviewSettings } = await load('android');
    await openPreviewSettings();
    expect(h.sendIntent).toHaveBeenCalledWith('android.settings.NOTIFICATION_SETTINGS');
    expect(h.openSettings).not.toHaveBeenCalled();
  });

  it('Android: falls back to the app page when the phone has no such screen', async () => {
    const { openPreviewSettings } = await load('android');
    h.sendIntent.mockRejectedValueOnce(new Error('no activity'));
    await openPreviewSettings();
    expect(h.openSettings).toHaveBeenCalledTimes(1);
  });
});
