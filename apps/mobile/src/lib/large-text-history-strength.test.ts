import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Seen on the iPhone SE simulator at the largest text (26 Dec 2026). The pictures are the real check; these keep the
// two places on the shared helpers.
const read = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8');

describe('largest text: the preview’s History and the Strength page', () => {
  it('puts each exercise’s line under its name, so "Assisted" is not broken inside the word', () => {
    const sheet = read('components/plan/history-sheet.tsx');
    expect(sheet).toContain('style={[{ gap: space[3] }, stackWhenLarge(large)]}');
    expect(sheet).toContain('style={[{ flex: 1 }, stackedFill(large)]}');
  });

  it('keeps "1 mo" and "3 mo" on one line inside their pills', () => {
    const page = read('app/(app)/progress-detail/strength.tsx');
    const picker = page.slice(page.indexOf('<Segmented'), page.indexOf('/>', page.indexOf('<Segmented')));
    expect(picker).toContain('testIDPrefix="strength-range"');
    expect(picker).toMatch(/^\s+fit$/m);
  });
});
