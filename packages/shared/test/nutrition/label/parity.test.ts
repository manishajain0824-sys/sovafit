// Local parity check: the TypeScript port against the frozen Python rules (parse2.py) on every test photo's text.
// The photos and their text stay on the owner's Mac (~/sovafit-ops), so this skips everywhere else.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseLabel, type LabelPass } from '../../../src/nutrition/label';
import { differences, show, type PyResult } from './compare';

const TEST = join(homedir(), 'sovafit-ops/feedback/2026-12-24-label-photo/test');
const DIRS = ['ocr', 'ocr-judge', 'ocr2'];
const REPORT = join(homedir(), 'sovafit-ops/checks/label-rules/parity.txt');
const here = existsSync(join(TEST, 'scripts/parse2.py'));

describe.skipIf(!here)('label rules: parity with parse2.py on every test photo', () => {
  it('gives identical results', () => {
    const ids: string[] = [];
    for (const d of DIRS) for (const f of readdirSync(join(TEST, d)).sort()) if (f.endsWith('.json')) ids.push(f.slice(0, -5));
    const tmp = mkdtempSync(join(tmpdir(), 'label-parity-'));
    const out = join(tmp, 'py.json');
    try {
      const run = spawnSync('python3', ['-I', 'scripts/parse2.py', DIRS.join(','), out, ...ids], { cwd: TEST, encoding: 'utf8' });
      expect(run.status, run.stderr).toBe(0);
      const py = JSON.parse(readFileSync(out, 'utf8')) as PyResult[];
      expect(py.map((r) => r.id)).toEqual(ids);
      const lines: string[] = [];
      let same = 0;
      for (const r of py) {
        const dir = DIRS.find((d) => existsSync(join(TEST, d, `${r.id}.json`)))!;
        const doc = JSON.parse(readFileSync(join(TEST, dir, `${r.id}.json`), 'utf8')) as { passes: LabelPass[] };
        let diff: string[];
        try {
          diff = differences(r, parseLabel(doc.passes));
        } catch (e) {
          diff = [`TypeScript threw ${String(e)}`];
        }
        if (!diff.length) same++;
        lines.push(`${diff.length ? 'DIFF' : 'SAME'} ${dir}/${r.id} ${show(r)}${diff.length ? `\n     ${diff.join('; ')}` : ''}`);
      }
      const head = [
        `label rules parity: TypeScript (packages/shared/src/nutrition/label) vs python3 -I scripts/parse2.py`,
        `run ${new Date().toISOString()}; folders ${DIRS.join(', ')}; compared basis, basis_check, vals, check, flags`,
        `${same} of ${py.length} identical`,
        '',
      ];
      mkdirSync(join(REPORT, '..'), { recursive: true });
      writeFileSync(REPORT, head.concat(lines).join('\n') + '\n');
      expect(same, `see ${REPORT}`).toBe(py.length);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 120_000);
});
