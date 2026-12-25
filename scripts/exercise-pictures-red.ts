// Red-muscle exercise pictures (plan ~/sovafit-ops/plans/exercise-pictures-red-muscle.md). Reads the drawing
// library's status.csv and out/ folder and makes, OUTSIDE the repo, the WebP pictures and 320 px previews with the exact
// settings of exercise-images.ts, plus a manifest. No picture file is committed.
//
//   pnpm --filter @caltracker/scripts exec tsx exercise-pictures-red.ts [--library <dir>] [--dest <dir>] [--dry-run]
//
// Defaults: library ~/sovafit-ops/exercise-drawings/library-2026-12-24, dest ~/sovafit-ops/exercise-drawings/upload-red.
// Only exercises whose start AND end picture are marked "pass" (and whose PNGs exist), whose slug is a built-in
// exercise (exercises.json of the library) and that are not in library-mismatch.csv are made. A rerun for the next wave
// only adds: an exercise already in dest is never rewritten. Nothing is written to the library folder.
//
// Object paths are NEW, beside the old ones: caltracker/red/<folder>/{0,1}.webp + -thumb.webp. The apps show every
// path under caltracker/ (packages/shared own-images.ts), so no app update is needed.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { thumbPathOf } from '@caltracker/shared';
import { processExerciseImage } from './exercise-images';
import { folderFor } from './caltracker-exercise-images';

/** Bucket folder of the red-muscle pictures; the apps show everything under caltracker/. */
export const RED_PREFIX = 'caltracker/red/';
export const PICTURES = ['start', 'end'] as const;

/**
 * The import's image_paths for a built-in exercise: what the row holds now if that is red-muscle pictures only
 * (caltracker/red/...), otherwise what the import computed. A re-import never puts the old pictures back.
 */
export function keepRedPictures(current: readonly string[] | null | undefined, computed: string[]): string[] {
  return current && current.length > 0 && current.every((p) => p.startsWith(RED_PREFIX)) ? [...current] : computed;
}

export interface StatusRow {
  slug: string;
  name: string;
  picture: string;
  result: string;
}

/** Quote-aware CSV parser: rows of fields. Pure. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  return rows;
}

/** Rows of a CSV with a header line, as objects keyed by the header. */
export function csvObjects(text: string): Record<string, string>[] {
  const [head, ...rest] = parseCsv(text);
  if (!head) return [];
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

/** Bucket folder of an exercise: its slug, lower case. Two slugs must never share one (checked in select). */
export function redFolder(slug: string): string {
  return folderFor(slug);
}

/** The four object paths of an exercise: start, start preview, end, end preview. */
export function redObjectPaths(slug: string): string[] {
  const folder = redFolder(slug);
  return [0, 1].flatMap((i) => [`${RED_PREFIX}${folder}/${i}.webp`, thumbPathOf(`${RED_PREFIX}${folder}/${i}.webp`)]);
}

export interface Selection {
  /** Exercises to build, in status.csv order. */
  include: { slug: string; name: string }[];
  /** Everything left out, with the reason. */
  skipped: { slug: string; reason: string }[];
}

/**
 * Which exercises go in: both pictures (start and end) marked "pass", both PNGs present, slug a built-in
 * external_id, not in the library-mismatch list. Pure; no I/O.
 */
export function selectExercises(input: {
  status: readonly StatusRow[];
  builtIn: ReadonlySet<string>;
  mismatch: ReadonlySet<string>;
  hasSource: (slug: string, picture: string) => boolean;
}): Selection {
  const bySlug = new Map<string, StatusRow[]>();
  for (const r of input.status) bySlug.set(r.slug, [...(bySlug.get(r.slug) ?? []), r]);
  const include: Selection['include'] = [];
  const skipped: Selection['skipped'] = [];
  const folders = new Map<string, string>();
  for (const [slug, rows] of bySlug) {
    const state = (p: string) => rows.filter((r) => r.picture === p).map((r) => r.result);
    const bad = PICTURES.find((p) => state(p).length !== 1 || state(p)[0] !== 'pass');
    if (bad) skipped.push({ slug, reason: `${bad} picture is not "pass"` });
    else if (!input.builtIn.has(slug)) skipped.push({ slug, reason: 'not a built-in exercise (external_id)' });
    else if (input.mismatch.has(slug)) skipped.push({ slug, reason: 'in library-mismatch.csv: decide before it goes in' });
    else if (PICTURES.some((p) => !input.hasSource(slug, p))) skipped.push({ slug, reason: 'picture file missing in out/' });
    else if (folders.has(redFolder(slug))) skipped.push({ slug, reason: `same folder as ${folders.get(redFolder(slug))}` });
    else {
      folders.set(redFolder(slug), slug);
      include.push({ slug, name: rows[0]!.name });
    }
  }
  return { include, skipped };
}

export interface ManifestRow {
  externalId: string;
  objectPath: string;
  bytes: number;
  sha256: string;
}

export const MANIFEST_HEAD = 'external_id\tobject_path\tbytes\tsha256';

export function formatManifest(rows: readonly ManifestRow[]): string {
  return [MANIFEST_HEAD, ...rows.map((r) => [r.externalId, r.objectPath, r.bytes, r.sha256].join('\t'))].join('\n') + '\n';
}

export function parseManifest(text: string): ManifestRow[] {
  return text
    .split('\n')
    .slice(1)
    .filter((l) => l.trim() !== '')
    .map((l) => {
      const [externalId, objectPath, bytes, sha256] = l.split('\t');
      return { externalId: externalId!, objectPath: objectPath!, bytes: Number(bytes), sha256: sha256! };
    });
}

export interface BuildResult {
  added: string[];
  alreadyThere: string[];
  skipped: Selection['skipped'];
  totalBytes: number;
}

/** Builds the pictures of every selected exercise that is not in dest yet, and rewrites manifest.tsv, wave.json, skipped.tsv. */
export async function build(opts: { library: string; dest: string; dryRun?: boolean }): Promise<BuildResult> {
  const { library, dest } = opts;
  const status = csvObjects(await readFile(path.join(library, 'status.csv'), 'utf8')) as unknown as StatusRow[];
  const mismatch = new Set(csvObjects(await readFile(path.join(library, 'library-mismatch.csv'), 'utf8')).map((r) => r.slug!));
  const builtIn = new Set((JSON.parse(await readFile(path.join(library, 'exercises.json'), 'utf8')) as { slug: string }[]).map((e) => e.slug));
  const src = (slug: string, picture: string) => path.join(library, 'out', `${slug}-${picture}.png`);
  const { include, skipped } = selectExercises({ status, builtIn, mismatch, hasSource: (s, p) => existsSync(src(s, p)) });

  const manifestFile = path.join(dest, 'manifest.tsv');
  const manifest = existsSync(manifestFile) ? parseManifest(await readFile(manifestFile, 'utf8')) : [];
  const done = new Set(manifest.map((m) => m.externalId));
  const added: string[] = [];
  const alreadyThere: string[] = [];
  for (const { slug } of include) {
    if (done.has(slug)) {
      alreadyThere.push(slug);
      continue;
    }
    const rows: ManifestRow[] = [];
    const files: [string, Buffer][] = [];
    for (const [i, picture] of PICTURES.entries()) {
      const { full, thumb } = await processExerciseImage(await readFile(src(slug, picture)));
      const [objectPath, thumbPath] = [redObjectPaths(slug)[i * 2]!, redObjectPaths(slug)[i * 2 + 1]!];
      for (const [p, b] of [[objectPath, full], [thumbPath, thumb]] as const) {
        files.push([p, b]);
        rows.push({ externalId: slug, objectPath: p, bytes: b.length, sha256: createHash('sha256').update(b).digest('hex') });
      }
    }
    if (!opts.dryRun) {
      for (const [p, b] of files) {
        const file = path.join(dest, 'files', p);
        if (existsSync(file)) throw new Error(`Refusing to overwrite ${file}`);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, b);
      }
    }
    manifest.push(...rows);
    added.push(slug);
  }
  if (!opts.dryRun) {
    await mkdir(dest, { recursive: true });
    await writeFile(manifestFile, formatManifest(manifest));
    const ids = [...new Set(manifest.map((m) => m.externalId))];
    // The wave file the migration function takes: external_id and the two shown pictures (previews follow by name).
    await writeFile(
      path.join(dest, 'wave.json'),
      JSON.stringify(ids.map((id) => ({ external_id: id, paths: [redObjectPaths(id)[0], redObjectPaths(id)[2]] })), null, 2) + '\n',
    );
    await writeFile(path.join(dest, 'skipped.tsv'), ['external_id\treason', ...skipped.map((s) => `${s.slug}\t${s.reason}`)].join('\n') + '\n');
  }
  return { added, alreadyThere, skipped, totalBytes: manifest.reduce((n, m) => n + m.bytes, 0) };
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { library: { type: 'string' }, dest: { type: 'string' }, 'dry-run': { type: 'boolean' } } });
  const home = os.homedir();
  const library = values.library ?? path.join(home, 'sovafit-ops/exercise-drawings/library-2026-12-24');
  const dest = values.dest ?? path.join(home, 'sovafit-ops/exercise-drawings/upload-red');
  if (path.resolve(dest).startsWith(path.resolve(library))) throw new Error('dest must not be inside the library (read-only)');
  const here = path.dirname(fileURLToPath(import.meta.url));
  if (path.resolve(dest).startsWith(path.resolve(here, '..'))) throw new Error('dest must be outside the repo');
  const r = await build({ library, dest, dryRun: values['dry-run'] === true });
  console.log(`Added ${r.added.length}, already there ${r.alreadyThere.length}, left out ${r.skipped.length}; ${(r.totalBytes / 1024).toFixed(0)} KB in total`);
  for (const s of r.skipped) console.log(`  left out ${s.slug}: ${s.reason}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
