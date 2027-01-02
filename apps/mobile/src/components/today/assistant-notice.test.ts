import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// React Native does not run in vitest, so this reads the sheet; the words have their own test in packages/shared.
const sheet = readFileSync(join(__dirname, 'assistant-notice.tsx'), 'utf8');

describe('what Sova uses, on the one-time notice', () => {
  it('names the plans and food notes after the list of what it reads and before the choice', () => {
    const at = sheet.indexOf('{words.noticePlans}');
    expect(at).toBeGreaterThan(sheet.indexOf('{words.noticeReads('));
    expect(at).toBeLessThan(sheet.indexOf('{words.noticeProvider('));
  });
});
