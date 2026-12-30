import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { keepRepsTogether } from '../lib/large-text';

const read = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8');

// Faults seen on the iPhone SE simulator at the largest text (26 Dec 2026). The pictures are the real check; these
// keep each screen on the shared helper.
describe('large text follow-ups', () => {
  it('a summary row never leaves the reps alone on a line, at any text size', () => {
    expect(keepRepsTogether('Best 12.5 kg assist × 8')).toBe('Best 12.5 kg assist ×\u00A08');
    expect(keepRepsTogether('Best 12 reps')).toBe('Best 12 reps');
    expect(read('components/log/summary-cards.tsx')).toContain('{keepRepsTogether(e.detail)}');
  });

  it('View summary on the preview stops growing before "summary" breaks', () => {
    const plan = read('app/(app)/plan/[id].tsx');
    expect(plan.match(/title="View summary"/g)).toHaveLength(3);
    expect(plan.match(/title="View summary" maxFontScale=\{SUMMARY_MAX_SCALE\}/g)).toHaveLength(3);
  });

  it('the Last session legend grows no further than the sheet’s headings', () => {
    expect(read('components/log-v2/history-sheet.tsx').match(/<Text maxFontSizeMultiplier=\{MAX_FONT_SCALE\} style=\{styles\.legendText\}>/g)).toHaveLength(2);
  });

  it('the preview’s History title stops growing before it breaks', () => {
    expect(read('components/plan/history-sheet.tsx')).toMatch(/maxFontSizeMultiplier=\{TITLE_MAX_SCALE\}[^>]*>\s*History/);
  });

  it('Strength’s Exercise card and its sessions stack at large text', () => {
    const strength = read('app/(app)/progress-detail/strength.tsx');
    expect(strength.match(/stackWhenLarge\(large\)/g)).toHaveLength(2);
    expect(strength.match(/style=\{\[styles\.grow, stackedFill\(large\)\]\}/g)).toHaveLength(2);
  });

  it('Today’s date of birth card gives its words the whole line at large text', () => {
    const card = read('components/today/dob-card.tsx');
    expect(card).toContain('wrapWhenLarge(large)');
    expect(card).toContain('large && styles.lineLarge');
  });
});
