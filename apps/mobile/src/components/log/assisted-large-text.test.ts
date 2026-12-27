import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { noteTakesRoom } from '../../lib/heading-size';

const read = (file: string) => readFileSync(join(__dirname, '..', '..', file), 'utf8');

describe('assisted weight label at large text (simulator, iPhone SE, 26 Dec 2026)', () => {
  it('"lifted" lies over the row only while the number leaves it room', () => {
    expect(noteTakesRoom(1)).toBe(false);
    expect(noteTakesRoom(1.1)).toBe(false);
    expect(noteTakesRoom(1.2)).toBe(true);
    expect(noteTakesRoom(3.1)).toBe(true);
  });

  it('the logger gives "lifted" its own line at large text', () => {
    expect(read('components/log/set-table.tsx')).toMatch(/noteTakesRoom\(fontScale\) \? styles\.cellNoteBelow : styles\.cellNote/);
  });

  it('the History headings grow no further than the size headingSize reckons with', () => {
    const sheet = read('components/log-v2/history-sheet.tsx');
    expect(sheet).toContain('Math.min(fontScale, MAX_FONT_SCALE)');
    expect(sheet.match(/maxFontSizeMultiplier=\{assisted \? MAX_FONT_SCALE : undefined\} numberOfLines=\{assisted \? 1 : undefined\}/g)).toHaveLength(3);
  });
});
