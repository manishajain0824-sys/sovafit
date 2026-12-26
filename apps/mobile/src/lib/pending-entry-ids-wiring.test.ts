import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// Both log sheets must send the id made when the sheet opened, so a second Save after a lost reply changes the same
// entry (saving.md S2). A source check: the sheets have no render test.
describe.each(['log-metric-sheet.tsx', 'log-metric-sheet-legacy.tsx'])('%s', (file) => {
  const src = readFileSync(join(__dirname, '../components/metrics', file), 'utf8');

  it('saves a new entry with the id kept for this open sheet', () => {
    expect(src).toMatch(/saveMyMetric\(\{[^}]*id: editing\?\.id \?\? pendingIds\.idFor\(/);
    expect(src).not.toMatch(/saveMyMetric\(\{[^}]*id: editing\?\.id \}/);
  });

  it('starts fresh on every open and after a confirmed save', () => {
    expect(src).toMatch(/if \(!visible\) return;\s*pendingIds\.reset\(\);/);
    expect(src).toMatch(/pendingIds\.saved\(/);
  });
});
