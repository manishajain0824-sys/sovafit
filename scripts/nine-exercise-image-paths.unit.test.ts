import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exerciseImageObjectPath } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { loadOwnImages } from './caltracker-exercise-images';
import { loadManifest } from './exercise-images';

const supabase = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'supabase');

describe('migration 20261224030000 (nine exercise pictures)', async () => {
  const migration = await readFile(path.join(supabase, 'migrations/20261224030000_nine_exercise_image_paths.sql'), 'utf8');
  const statement = migration.slice(migration.indexOf('\nupdate public.exercises e\n') + 1);
  const pairs = [...statement.matchAll(/^ {2}\('([^']+)', '([^']+)'\),?$/gm)].map((m) => [m[1]!, m[2]!] as const);

  it('is the statement its database test runs', async () => {
    expect(statement.startsWith('update public.exercises e\n')).toBe(true);
    expect(await readFile(path.join(supabase, 'tests/nine_exercise_image_paths.test.sql'), 'utf8')).toContain(`$link$\n${statement}$link$`);
  });

  it('names nine exercises with the folders of our pictures table', async () => {
    const { exercises } = await loadOwnImages();
    expect(pairs).toHaveLength(9);
    for (const [id, folder] of pairs) expect(exercises[id]?.folder).toBe(folder);
  });

  it('replaces exactly the two scraped photos the import gave each of them', async () => {
    const { exercises } = await loadManifest();
    for (const [id] of pairs) {
      expect(exercises[id]?.images.map((i) => exerciseImageObjectPath(i.path))).toEqual([
        `free-exercise-db/${id}/0.webp`,
        `free-exercise-db/${id}/1.webp`,
      ]);
    }
  });
});
