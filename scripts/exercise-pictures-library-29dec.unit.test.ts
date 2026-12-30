import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { checkDefs, type Drawing } from './exercise-pictures-library-11';
import { DEFS_FILE, PICTURES_ONLY, buildLibrary29dec, renderBlock } from './exercise-pictures-library-29dec';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATION = path.join(ROOT, 'supabase/migrations/20261229410000_library_exercises_29dec.sql');
const PGTAP = path.join(ROOT, 'supabase/tests/library_exercises_29dec.test.sql');
const HOLD = 'caltracker:shoulder-external-rotation-strength-test';
const defs = JSON.parse(await readFile(DEFS_FILE, 'utf8')) as Parameters<typeof renderBlock>[0];
const ids = [...defs, ...PICTURES_ONLY].map((d) => d.externalId);

describe('library 29 Dec', () => {
  it('has 6 new clean rows and 6 existing built-ins that only get pictures', () => {
    expect(defs).toHaveLength(6);
    expect(() => checkDefs(defs)).not.toThrow();
    expect(PICTURES_ONLY).toHaveLength(6);
    expect(new Set(ids).size).toBe(12);
    expect(ids.join(' ')).not.toMatch(/close.grip/i);
  });

  it('the migration and every copy in the pgTAP file carry exactly the rows of the JSON', async () => {
    const block = renderBlock(defs);
    const sql = await readFile(MIGRATION, 'utf8');
    expect(sql).toContain(block);
    const test = await readFile(PGTAP, 'utf8');
    const copies = test.split('-- >>> library-29dec rows').length - 1;
    expect(copies).toBeGreaterThanOrEqual(2);
    expect(test.split(block).length - 1).toBe(copies);
  });

  it('the migration sets versioned pictures for exactly these 12', async () => {
    const sql = await readFile(MIGRATION, 'utf8');
    const wave = JSON.parse(sql.slice(sql.indexOf('$wave$[') + 6, sql.indexOf(']$wave$') + 1)) as { external_id: string; paths: string[] }[];
    expect(wave.map((w) => w.external_id).sort()).toEqual([...ids].sort());
    for (const w of wave) {
      expect(w.paths).toHaveLength(w.external_id === HOLD ? 1 : 2);
      for (const p of w.paths) expect(p).toMatch(/^caltracker\/red\/[a-z0-9-]+\/[0-9a-f]{10}\/[01]\.webp$/);
    }
  });

  it('builds 46 files: a picture and a preview each', { timeout: 20_000 }, async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'lib29-'));
    const drawings: Record<string, Drawing> = {};
    let shade = 0;
    const png = async (): Promise<string> => {
      const f = path.join(dir, `s${++shade}.png`);
      await sharp({ create: { width: 120, height: 90, channels: 3, background: { r: shade * 9, g: 80, b: 90 } } }).png().toFile(f);
      return f;
    };
    for (const id of ids) drawings[id] = id === HOLD ? { hold: await png() } : { start: await png(), end: await png() };
    const r = await buildLibrary29dec({ defs, drawings, dest: path.join(dir, 'out') });
    expect(r.files).toBe(46);
    expect(r.wave).toHaveLength(12);
  });
});
