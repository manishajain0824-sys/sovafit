import { describe, expect, it, vi } from 'vitest';
import { contrastRatio } from '@caltracker/design-tokens';

vi.mock('react-native', () => ({ PlatformColor: vi.fn(), DynamicColorIOS: vi.fn(), Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios } }));

const { onPhoto } = await import('./theme');

describe('photo carousel counter pill', () => {
  it('uses the same dark pill and light text in Light and Dark (it sits on a photo, not the theme), at least 4.5:1', () => {
    expect(contrastRatio(onPhoto.text, onPhoto.shade)).toBeGreaterThanOrEqual(4.5);
  });
});
