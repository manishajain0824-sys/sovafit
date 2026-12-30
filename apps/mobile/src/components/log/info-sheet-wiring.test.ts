// The tag explanation sheet (and the log's other one-message sheets) read from source: at the largest text on a small
// phone it is taller than the screen, so it keeps below the status bar and its lines scroll under the fixed header.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./log-sheets.tsx', import.meta.url), 'utf8');
const sheet = source.slice(source.indexOf('export function InfoSheet'), source.indexOf('export function RemoveExerciseButton'));

describe('InfoSheet at the largest text', () => {
  it('is never taller than the room under the status bar', () => {
    expect(sheet).toContain('maxHeight: sheetMaxHeight(height, insets.top)');
  });
  it('scrolls its lines, with the title and X kept above them', () => {
    const scroll = sheet.indexOf('<ScrollView testID={`${testID}-scroll`} style={styles.tall}');
    expect(scroll).toBeGreaterThan(sheet.indexOf('<SheetHeader'));
    expect(sheet.indexOf('{lines.map(')).toBeGreaterThan(scroll);
    expect(sheet.indexOf('{lines.map(')).toBeLessThan(sheet.indexOf('</ScrollView>'));
    expect(source).toMatch(/tall: \{ flexGrow: 0, flexShrink: 1 \}/);
  });
});
