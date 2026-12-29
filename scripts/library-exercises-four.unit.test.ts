import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderInsertSql, type LibraryExercise } from './exercise-pictures-library-11';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const defs = JSON.parse(await readFile(path.join(HERE, 'library-exercises-four.json'), 'utf8')) as LibraryExercise[];
// The same insert the library-11 script renders, with this migration's own markers.
const block = renderInsertSql(defs).replace(/library-11 rows[^\n]*/g, 'library-four rows');

describe('library-exercises-four.json matches the migration and the pgTAP file', () => {
  it('the migration carries exactly the rows of the JSON', async () => {
    const sql = await readFile(path.join(ROOT, 'supabase/migrations/20261228250000_library_exercises_four.sql'), 'utf8');
    expect(sql).toContain(block);
    expect(sql.split('-- >>> library-four rows')).toHaveLength(2);
  });

  it('every copy of the insert in the pgTAP file is the same block', async () => {
    const sql = await readFile(path.join(ROOT, 'supabase/tests/library_exercises_four.test.sql'), 'utf8');
    const copies = sql.split('-- >>> library-four rows').length - 1;
    expect(copies).toBeGreaterThanOrEqual(2);
    expect(sql.split(block).length - 1).toBe(copies);
  });

  it('one-sided exercises are marked: only the torso rotation machine is per side', () => {
    expect(Object.fromEntries(defs.map((d) => [d.name, d.perSide]))).toEqual({
      'Torso Rotation Machine': 'side',
      'Lateral Raise Machine': null,
      'Dragon Flag': null,
      'Barbell Single-Leg Romanian Deadlift': null,
    });
  });

  it('the dragon flag says the weight is never on the neck', () => {
    expect(defs.find((d) => d.name === 'Dragon Flag')!.instructions.join(' ')).toMatch(/never on your neck/);
  });
});
