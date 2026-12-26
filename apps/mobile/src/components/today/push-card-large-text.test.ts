import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Seen on the iPhone SE simulator at the largest text (26 Dec 2026): the sentence was squeezed to a hairline beside
// "Turn on" and the card grew a screen tall. The pictures are the real check; this keeps the card on the shared helper.
describe('Today’s notifications card at large text', () => {
  const card = readFileSync(join(__dirname, 'push-card.tsx'), 'utf8');

  it('gives the bell and the words the whole line, with Turn on and × under them', () => {
    expect(card).toContain('wrapWhenLarge(large)');
    expect(card).toContain('style={[styles.words, large && styles.wordsLarge, { gap: space[3] }]}');
    expect(card).toMatch(/wordsLarge: \{ flexGrow: 1, flexShrink: 0, flexBasis: '100%' \}/);
  });
});
