import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// Both log sheets must send the id kept for that metric until its save is confirmed, so a second Save after a lost
// reply changes the same entry (saving.md S2), also after the sheet was closed and opened again (later.md, 25 Dec).
// A source check: the sheets have no render test.
describe.each(['log-metric-sheet.tsx', 'log-metric-sheet-legacy.tsx'])('%s', (file) => {
  const src = readFileSync(join(__dirname, '../components/metrics', file), 'utf8');

  it('saves a new entry with the kept id', () => {
    expect(src).toMatch(/saveMyMetric\(\{[^}]*id: editing\?\.id \?\? pendingIds\.idFor\(/);
    expect(src).not.toMatch(/saveMyMetric\(\{[^}]*id: editing\?\.id \}/);
  });

  it('keeps the ids per person and workspace, not per sheet', () => {
    expect(src).toContain("pendingEntryIdsFor(me && workspaceId ? `${me}:${workspaceId}` : null)");
    expect(src).not.toContain('makePendingEntryIds');
  });

  it('on every open drops only the ids whose entries the list shows, and one more after a confirmed save', () => {
    expect(src).toMatch(/if \(!visible\) return;\s*pendingIds\.opened\(entriesRef\.current\.map\(\(e\) => e\.id\)\);/);
    expect(src).not.toContain('pendingIds.reset(');
  });

  it('asks for the id with the date being saved, and clears by the id that was sent (never by metric)', () => {
    expect(src).toMatch(/const sent =\s*editing && kind === 'weighin'/);
    expect(src).toMatch(/pendingIds\.idFor\((savedKey|key), date\)/);
    expect(src).toContain('pendingIds.saved(sent);');
    expect(src.match(/pendingIds\.saved\(/g)).toHaveLength(1);
  });
});
