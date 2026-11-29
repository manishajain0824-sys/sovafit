// Pictures CalTracker owns (illustrations made for the product) for built-in exercises that have no
// free-exercise-db photo. They are committed, already processed, under exercise-images/caltracker/<folder>/:
// 0.webp (start) and 1.webp (end), each with its -thumb.webp, the same sizes the import makes from free-exercise-db
// photos. import-exercises.ts uploads them to the exercise-images bucket at caltracker/<folder>/... .
//
// To add or replace pictures: put "NNA <Exercise Name>.png" (start) and "NNB <Exercise Name>.png" (end) in a folder,
// add the exercise to caltracker-exercise-images.json, then run
//   pnpm --filter @caltracker/scripts exec tsx caltracker-exercise-images.ts <png-folder>
// That rebuilds every exercise's pictures, so the folder needs the drawings of all of them. To add a batch without
// the source drawings of the rest, add --batch: exercises with no drawings in the folder are left as committed.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { thumbPathOf } from '@caltracker/shared';
import { processExerciseImage } from './exercise-images';

/** Bucket folder of CalTracker's own pictures; free-exercise-db photos live under free-exercise-db/. */
export const OWN_IMAGE_PREFIX = 'caltracker/';
/** Start then end picture, as for free-exercise-db exercises. */
export const OWN_IMAGE_FILES = ['0.webp', '1.webp'] as const;

const here = path.dirname(fileURLToPath(import.meta.url));
export const OWN_IMAGES_FILE = path.join(here, 'caltracker-exercise-images.json');
export const OWN_IMAGES_DIR = path.join(here, 'exercise-images', 'caltracker');

export interface OwnImageEntry {
  /** Exact name of the built-in exercise; used to find the source drawings. */
  name: string;
  /** Folder under exercise-images/caltracker/ and under caltracker/ in the bucket. */
  folder: string;
}

export interface OwnImageTable {
  licence: string;
  /** Exercise id (exercises.external_id) -> its pictures. */
  exercises: Record<string, OwnImageEntry>;
}

const FOLDER = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The folder name for an exercise name: "Kettlebell Halo" -> "kettlebell-halo". */
export function folderFor(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Throws a clear error on the first problem. Pure; no I/O. */
export function validateOwnImages(raw: unknown): OwnImageTable {
  if (typeof raw !== 'object' || raw === null) throw new Error('Own exercise pictures file must be an object');
  const t = raw as Partial<OwnImageTable>;
  if (typeof t.licence !== 'string' || t.licence.trim() === '') throw new Error('Own exercise pictures: missing licence');
  if (typeof t.exercises !== 'object' || t.exercises === null) throw new Error('Own exercise pictures: missing exercises');
  const folders = new Set<string>();
  for (const [id, e] of Object.entries(t.exercises)) {
    if (typeof e.name !== 'string' || e.name.trim() === '') throw new Error(`Own exercise pictures ${id}: missing name`);
    if (!FOLDER.test(String(e.folder))) throw new Error(`Own exercise pictures ${id}: bad folder ${String(e.folder)}`);
    if (folders.has(e.folder)) throw new Error(`Own exercise pictures ${id}: folder ${e.folder} used twice`);
    folders.add(e.folder);
  }
  return t as OwnImageTable;
}

export async function loadOwnImages(file: string = OWN_IMAGES_FILE): Promise<OwnImageTable> {
  return validateOwnImages(JSON.parse(await readFile(file, 'utf8')));
}

/** Bucket paths of an exercise's own pictures (start, end), e.g. caltracker/burpee/0.webp. */
export function ownImageObjectPaths(entry: OwnImageEntry): string[] {
  return OWN_IMAGE_FILES.map((f) => `${OWN_IMAGE_PREFIX}${entry.folder}/${f}`);
}

/** Every committed file behind a bucket path: the picture and its thumbnail, as [bucket path, local file]. */
export function ownImageFiles(objectPath: string, dir: string = OWN_IMAGES_DIR): [string, string][] {
  return [objectPath, thumbPathOf(objectPath)].map((p) => [p, path.join(dir, p.slice(OWN_IMAGE_PREFIX.length))]);
}

export interface DrawingPair {
  entry: OwnImageEntry;
  /** File names of the start ("NNA <Name>.png") and end ("NNB <Name>.png") drawings. */
  start: string;
  end: string;
}

/**
 * Finds each exercise's start and end drawing among the file names of a folder. By default every exercise needs
 * exactly one of each. With batch, exercises with neither are skipped (their committed pictures stay), but half a
 * pair, a duplicate or a batch with no exercise at all is still an error. Pure; no I/O.
 */
export function matchDrawings(entries: readonly OwnImageEntry[], files: readonly string[], opts: { batch?: boolean } = {}): DrawingPair[] {
  const find = (entry: OwnImageEntry, letter: 'A' | 'B') =>
    files.filter((f) => /^\d\d$/.test(f.slice(0, 2)) && f === `${f.slice(0, 2)}${letter} ${entry.name}.png`);
  const pairs: DrawingPair[] = [];
  for (const entry of entries) {
    const [a, b] = [find(entry, 'A'), find(entry, 'B')];
    if (opts.batch && a.length === 0 && b.length === 0) continue;
    for (const [letter, found] of [['A', a], ['B', b]] as const) {
      if (found.length !== 1) throw new Error(`Expected one "NN${letter} ${entry.name}.png", found ${found.length}`);
    }
    pairs.push({ entry, start: a[0]!, end: b[0]! });
  }
  if (pairs.length === 0) throw new Error('No drawings for any exercise in caltracker-exercise-images.json');
  return pairs;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({ options: { batch: { type: 'boolean' } }, allowPositionals: true });
  const src = positionals[0];
  if (!src) throw new Error('Usage: caltracker-exercise-images.ts [--batch] <folder of "NNA <Name>.png" / "NNB <Name>.png">');
  const dir = path.resolve(process.env.INIT_CWD ?? process.cwd(), src);
  const table = await loadOwnImages();
  const pairs = matchDrawings(Object.values(table.exercises), await readdir(dir), { batch: values.batch === true });
  for (const { entry, start, end } of pairs) {
    const out = path.join(OWN_IMAGES_DIR, entry.folder);
    await mkdir(out, { recursive: true });
    for (const [i, file] of [start, end].entries()) {
      const { full, thumb } = await processExerciseImage(await readFile(path.join(dir, file)));
      await writeFile(path.join(out, `${i}.webp`), full);
      await writeFile(path.join(out, `${i}-thumb.webp`), thumb);
    }
  }
  console.log(`Wrote pictures for ${pairs.length} exercises to ${OWN_IMAGES_DIR}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
