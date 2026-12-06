import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The feed sticker card's art must not wait on a layout event: it was blank in the Light review shots (iPhone 17 first
// shot, SE twice) because it was only mounted once onLayout had reported a width.
const src = readFileSync(new URL('./feed-sticker-card.tsx', import.meta.url), 'utf8');

describe('feed sticker card art', () => {
  it('is drawn from the first frame, not gated on a measured width', () => {
    expect(src).not.toMatch(/art > 0 \?/);
    expect(src).toMatch(/feedArtGuess\(windowWidth\)/);
  });
});
