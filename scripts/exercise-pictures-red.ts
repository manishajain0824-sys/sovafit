// Red-muscle exercise pictures (plan ~/sovafit-ops/plans/exercise-pictures-red-muscle.md). Reads the drawing
// library's status.csv and out/ folder and makes, OUTSIDE the repo, the WebP pictures and 320 px previews with the exact
// settings of exercise-images.ts, plus a manifest. No picture file is committed.
//
//   pnpm --filter @caltracker/scripts exec tsx exercise-pictures-red.ts [--library <dir>] [--dest <dir>] [--dry-run]
//     [--batches 1,2] [--names wave-1-names.md] [--migration supabase/migrations/20261224145000_exercise_pictures_red.sql]
// Who waits or is rechecked: exercise-pictures-red-waiting.json (the one place); --names and --migration are generated from the build.
//
// Defaults: library ~/sovafit-ops/exercise-drawings/library-2026-12-24, dest ~/sovafit-ops/exercise-drawings/upload-red.
// Only exercises whose start AND end picture are marked "pass" (and whose PNGs exist), whose slug is a built-in
// exercise (exercises.json of the library) and that are not on the short waiting list (WAITING) are made. A rerun for the next wave
// only adds: an exercise already in dest is never rewritten. Nothing is written to the library folder.
//
// Pictures: "start" + "end" (two), or a single "hold" (status.csv picture = hold; one picture). An exercise with only a
// start row is NOT guessed to be a hold: it is left out until the row says hold (or the end is drawn). Optional
// library/shared.csv (slug,same_as): the exercise reuses the pictures of another exercise (no copy; same object paths).
// library/fable-check.md (required): its table (| slug | verdict | reason |) lists flagged exercises; a REDRAW verdict leaves
// the exercise out, a slug not in the table counts as OK. A missing file or table, or a verdict it cannot read, stops
// the script (fail closed).
//
// Object paths are NEW, beside the old ones: caltracker/red/<folder>/{0,1}.webp + -thumb.webp. The apps show every
// path under caltracker/ (packages/shared own-images.ts), so no app update is needed.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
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

/** Which pictures an exercise needs: a hold has the single "hold" picture, anything else start and end. */
export function neededPictures(pictures: readonly string[]): readonly string[] {
  return pictures.includes('hold') ? ['hold'] : PICTURES;
}

export interface WaitingFile {
  /** Left out of the wave until decided: status.csv slug -> the reason in plain words. */
  waiting: Record<string, string>;
  /** Still in the wave but flagged "being rechecked" in wave-1-names.md. */
  recheck: string[];
}
export const WAITING_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'exercise-pictures-red-waiting.json');

/** The ONE place that says which exercises wait or are rechecked (exercise-pictures-red-waiting.json). Throws on a bad file. */
export function parseWaiting(text: string): WaitingFile {
  const raw = JSON.parse(text) as Partial<WaitingFile>;
  if (typeof raw.waiting !== 'object' || raw.waiting === null || !Array.isArray(raw.recheck)) throw new Error('waiting file: needs "waiting" and "recheck"');
  for (const [k, v] of Object.entries(raw.waiting)) if (typeof v !== 'string' || v === '') throw new Error(`waiting file: ${k} needs a reason`);
  // status.csv has our own extras without the prefix; both spellings mean the same exercise.
  const slug = (k: string) => k.replace(/^caltracker:/, '');
  return { waiting: Object.fromEntries(Object.entries(raw.waiting).map(([k, v]) => [slug(k), v])), recheck: raw.recheck.map(slug) };
}

/** Throws when a listed name is not a status.csv slug: a typing mistake must never let a waiting exercise through. Pure. */
export function checkWaiting(file: WaitingFile, slugs: ReadonlySet<string>): void {
  const unknown = [...Object.keys(file.waiting), ...file.recheck].filter((k) => !slugs.has(k));
  if (unknown.length > 0) throw new Error(`waiting file: not in status.csv: ${unknown.join(', ')}`);
}

export async function loadWaiting(file: string = WAITING_FILE): Promise<WaitingFile> {
  return parseWaiting(await readFile(file, 'utf8'));
}

/** The migration's wave-1 call with its row list replaced by `wave` (what the build wrote to wave.json). Pure. */
export function patchMigration(sql: string, wave: readonly { external_id: string; paths: readonly string[] }[]): string {
  const rows = wave.map((w) => `  {"external_id": ${JSON.stringify(w.external_id)}, "paths": [${w.paths.map((p) => JSON.stringify(p)).join(', ')}]}`).join(',\n');
  const a = sql.indexOf('$wave$[\n');
  const b = sql.indexOf('\n]$wave$');
  if (a < 0 || b < a) throw new Error('migration has no $wave$[ ... ]$wave$ block');
  return sql.slice(0, a) + '$wave$[\n' + rows + sql.slice(b);
}

/** wave-1-names.md (plain words for the owner): names in the app, then what waits and why. Pure. */
export function renderNames(input: {
  included: readonly { name: string; slug: string; pictures: number }[];
  waiting: readonly { name: string; reason: string }[];
  recheck: ReadonlySet<string>;
}): string {
  const lines = [...input.included]
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
    .map((e) => `${e.name}${e.pictures === 1 ? ' (one picture, a hold)' : ''}${input.recheck.has(e.slug) ? ' (being rechecked)' : ''}`);
  const waiting = [...input.waiting].sort((a, b) => a.name.localeCompare(b.name)).map((w) => `- ${w.name}: ${w.reason}`);
  return [
    `# Wave 1: exercises that get the new red-muscle pictures (${lines.length})`,
    '',
    'These names are as they appear in the app. Each gets a start and an end picture, except holds (one picture).',
    '',
    ...lines,
    '',
    `## Waiting (${waiting.length})`,
    'These are left out for now and keep the pictures they have today.',
    '',
    ...waiting,
    '',
  ].join('\n');
}

/**
 * Slugs with a REDRAW verdict in the table of fable-check.md ("| slug | OK / REDRAW | reason |"; a cell may list several slugs
 * separated by commas, a `caltracker:` prefix is dropped to match status.csv). Verdicts read: OK..., REDRAW..., "not drawn yet".
 * Fails closed: no table, or a verdict it cannot read, throws. Slugs not in the table count as OK. Pure.
 */
export function parseFableCheck(text: string): Set<string> {
  const redraw = new Set<string>();
  let inTable = false;
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line.startsWith('|')) continue;
    const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    if (/^-+$/.test((cells[0] ?? '').replace(/[:\s]/g, ''))) continue;
    if (/^slug$/i.test(cells[0] ?? '')) {
      inTable = true;
      continue;
    }
    if (!inTable) continue;
    const verdict = (cells[1] ?? '').toLowerCase();
    if (!/^(ok|redraw|not drawn yet)\b/.test(verdict)) throw new Error(`fable-check.md line ${i + 1}: verdict cannot be read: "${cells[1] ?? ''}"`);
    if (verdict.startsWith('redraw')) {
      for (const slug of (cells[0] ?? '').split(',').map((x) => x.replace(/`/g, '').trim().replace(/^caltracker:/, ''))) {
        if (slug === '') throw new Error(`fable-check.md line ${i + 1}: no slug`);
        redraw.add(slug);
      }
    }
  }
  if (!inTable) throw new Error('fable-check.md has no "| slug | ... |" table');
  return redraw;
}

/** Rows of shared.csv (slug,same_as): slug -> the exercise whose pictures it uses. Throws on a bad row. Pure. */
export function parseShared(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of csvObjects(text)) {
    if (!r.slug || !r.same_as || r.slug === r.same_as) throw new Error(`shared.csv: bad row ${JSON.stringify(r)}`);
    if (out.has(r.slug)) throw new Error(`shared.csv: ${r.slug} listed twice`);
    out.set(r.slug, r.same_as);
  }
  return out;
}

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
  batch?: string;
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

/** Version of an exercise's pictures: the first 10 hex digits of the sha256 over its full pictures' hashes. A redrawn picture is a new path. */
export function versionOf(fullHashes: readonly string[]): string {
  return createHash('sha256').update(fullHashes.join(',')).digest('hex').slice(0, 10);
}

/**
 * The object paths of an exercise: picture, its preview, then the same for the second picture (count 2, the default). The
 * version is part of the path (caltracker/red/<folder>/<version>/0.webp), so a redrawn picture never reuses an old path.
 */
export function redObjectPaths(slug: string, version: string, count = 2): string[] {
  if (!/^[0-9a-f]{10}$/.test(version)) throw new Error(`bad version ${version}`);
  const folder = `${RED_PREFIX}${redFolder(slug)}/${version}`;
  return Array.from({ length: count }, (_, i) => i).flatMap((i) => [`${folder}/${i}.webp`, thumbPathOf(`${folder}/${i}.webp`)]);
}

export interface Selection {
  /** Exercises to build or reuse, in status.csv order. `sameAs` is set for an exercise that shares another's pictures. */
  include: { slug: string; externalId: string; name: string; pictures: string[]; sameAs?: string }[];
  /** Everything left out, with the reason. */
  skipped: { slug: string; reason: string }[];
}

/**
 * Which exercises go in: all needed pictures (start + end, or a single hold) marked "pass" with their PNGs present, slug a
 * built-in external_id, not on the waiting list, not marked REDRAW in fable-check.md. A shared exercise needs no pictures of
 * its own but its source must be included. Pure; no I/O.
 */
export function selectExercises(input: {
  status: readonly StatusRow[];
  builtIn: ReadonlySet<string>;
  waiting: ReadonlyMap<string, string>;
  hasSource: (slug: string, picture: string) => boolean;
  shared?: ReadonlyMap<string, string>;
  redraw?: ReadonlySet<string>;
}): Selection {
  const bySlug = new Map<string, StatusRow[]>();
  for (const r of input.status) bySlug.set(r.slug, [...(bySlug.get(r.slug) ?? []), r]);
  // status.csv slugs of our own extras ("burpee") are built in as "caltracker:burpee".
  const externalIdOf = (slug: string): string | undefined =>
    input.builtIn.has(slug) ? slug : input.builtIn.has(`caltracker:${slug}`) ? `caltracker:${slug}` : undefined;
  const names = new Map<string, string>();
  for (const [slug, rows] of bySlug) names.set(slug, rows[0]!.name);
  const include: Selection['include'] = [];
  const skipped: Selection['skipped'] = [];
  const folders = new Map<string, string>();
  const common = (slug: string): string | undefined =>
    !externalIdOf(slug)
      ? 'not a built-in exercise (external_id)'
      : (input.waiting.get(slug) ?? input.waiting.get(externalIdOf(slug)!.replace(/^caltracker:/, '')))
        ? `waits: ${input.waiting.get(slug) ?? input.waiting.get(externalIdOf(slug)!.replace(/^caltracker:/, ''))}`
        : input.redraw?.has(slug)
          ? 'Fable check says REDRAW (fable-check.md)'
          : undefined;
  for (const [slug, rows] of bySlug) {
    if (input.shared?.has(slug)) continue; // handled below: its pictures are another exercise's
    const need = neededPictures(rows.map((r) => r.picture));
    const state = (p: string) => rows.filter((r) => r.picture === p).map((r) => r.result);
    const bad = need.find((p) => state(p).length !== 1 || state(p)[0] !== 'pass');
    const other = common(slug);
    if (bad) skipped.push({ slug, reason: `${bad} picture is not "pass"${bad === 'end' && state('start').length ? ' (a hold needs a "hold" row)' : ''}` });
    else if (other) skipped.push({ slug, reason: other });
    else if (need.some((p) => !input.hasSource(slug, p))) skipped.push({ slug, reason: 'picture file missing in out/' });
    else if (folders.has(redFolder(externalIdOf(slug)!))) skipped.push({ slug, reason: `same folder as ${folders.get(redFolder(externalIdOf(slug)!))}` });
    else {
      folders.set(redFolder(externalIdOf(slug)!), slug);
      include.push({ slug, externalId: externalIdOf(slug)!, name: rows[0]!.name, pictures: [...need] });
    }
  }
  for (const [slug, sameAs] of input.shared ?? []) {
    const source = include.find((i) => i.slug === sameAs && !i.sameAs);
    const other = common(slug);
    if (!source) skipped.push({ slug, reason: `shares pictures with ${sameAs}, which is not included` });
    else if (other) skipped.push({ slug, reason: other });
    else include.push({ slug, externalId: externalIdOf(slug)!, name: names.get(slug) ?? slug, pictures: source.pictures, sameAs });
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
  /** Counts of the selection: two pictures, one picture (hold), sharing another exercise's pictures. */
  two: number;
  one: number;
  shared: number;
  added: string[];
  alreadyThere: string[];
  /** Were in dest with other pictures: replaced. */
  redrawn: string[];
  /** Of `redrawn`: those whose pixels changed since the last build (the rest only got a new path). */
  changedDrawings: string[];
  /** Were in dest but are not selected any more: files removed. */
  removed: string[];
  skipped: Selection['skipped'];
  totalBytes: number;
}

/**
 * Makes dest hold exactly the selected exercises: builds new ones, replaces a redrawn picture, removes the files of exercises
 * no longer selected (dest holds only files made here), and rewrites manifest.tsv, wave.json, skipped.tsv.
 */
export async function build(opts: { library: string; dest: string; dryRun?: boolean; batches?: readonly string[] | undefined; namesFile?: string | undefined; migrationFile?: string | undefined; waiting?: WaitingFile }): Promise<BuildResult> {
  const { library, dest } = opts;
  const allStatus = csvObjects(await readFile(path.join(library, 'status.csv'), 'utf8')) as unknown as StatusRow[];
  // --batches 1,2: only these status.csv batches (a later batch must not slip into a wave).
  const status = opts.batches ? allStatus.filter((r) => opts.batches!.includes(r.batch ?? '')) : allStatus;
  const builtIn = new Set((JSON.parse(await readFile(path.join(library, 'exercises.json'), 'utf8')) as { slug: string }[]).map((e) => e.slug));
  const src = (slug: string, picture: string) => path.join(library, 'out', `${slug}-${picture}.png`);
  const optional = async (f: string) => (existsSync(path.join(library, f)) ? readFile(path.join(library, f), 'utf8') : undefined);
  const sharedText = await optional('shared.csv');
  const shared = sharedText === undefined ? new Map<string, string>() : parseShared(sharedText);
  const waitingFile = opts.waiting ?? (await loadWaiting());
  checkWaiting(waitingFile, new Set(allStatus.map((r) => r.slug)));
  const fableFile = path.join(library, 'fable-check.md');
  if (!existsSync(fableFile)) throw new Error('fable-check.md is missing in the library folder');
  const redraw = parseFableCheck(await readFile(fableFile, 'utf8'));
  const { include, skipped } = selectExercises({ status, builtIn, waiting: new Map(Object.entries(waitingFile.waiting)), hasSource: (s, p) => existsSync(src(s, p)), shared, redraw });

  const manifestFile = path.join(dest, 'manifest.tsv');
  const before = existsSync(manifestFile) ? parseManifest(await readFile(manifestFile, 'utf8')) : [];
  const manifest: ManifestRow[] = [];
  const added: string[] = [];
  const alreadyThere: string[] = [];
  const redrawn: string[] = [];
  const changedDrawings: string[] = [];
  for (const { slug, externalId, pictures, sameAs } of include) {
    if (sameAs) continue;
    const made: { full: Buffer; thumb: Buffer }[] = [];
    for (const picture of pictures) made.push(await processExerciseImage(await readFile(src(slug, picture))));
    const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    const paths = redObjectPaths(externalId, versionOf(made.map((m) => hash(m.full))), pictures.length);
    const rows: ManifestRow[] = [];
    const files: [string, Buffer][] = [];
    for (const [i, m] of made.entries()) {
      for (const [p, b] of [[paths[i * 2]!, m.full], [paths[i * 2 + 1]!, m.thumb]] as const) {
        files.push([p, b]);
        rows.push({ externalId, objectPath: p, bytes: b.length, sha256: hash(b) });
      }
    }
    const old = before.filter((m) => m.externalId === externalId);
    const same = old.length === rows.length && rows.every((r) => old.some((o) => o.objectPath === r.objectPath && o.sha256 === r.sha256) && existsSync(path.join(dest, 'files', r.objectPath)));
    manifest.push(...rows);
    if (same) {
      alreadyThere.push(externalId);
      continue;
    }
    (old.length > 0 ? redrawn : added).push(externalId);
    // A picture whose pixels differ from the last build (compared by file name, as the folder name changes with the version).
    const leaf = (o: string) => o.slice(o.lastIndexOf('/') + 1);
    if (old.length > 0 && !rows.every((r) => old.some((o) => leaf(o.objectPath) === leaf(r.objectPath) && o.sha256 === r.sha256))) changedDrawings.push(externalId);
    if (opts.dryRun) continue;
    for (const [p, b] of files) {
      const file = path.join(dest, 'files', p);
      // Paths carry the version, so an existing file can only be the same picture; anything else is a bug: never overwrite.
      if (existsSync(file) && createHash('sha256').update(await readFile(file)).digest('hex') !== createHash('sha256').update(b).digest('hex')) throw new Error(`Refusing to overwrite ${file}`);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, b);
    }
  }
  const keep = new Set(manifest.map((m) => m.objectPath));
  const gone = before.filter((m) => !keep.has(m.objectPath));
  const removed = [...new Set(gone.map((m) => m.externalId))].filter((id) => !manifest.some((m) => m.externalId === id));
  if (!opts.dryRun) {
    for (const g of gone) {
      if (!g.objectPath.startsWith('caltracker/red/') || g.objectPath.includes('..')) throw new Error(`manifest: unexpected path ${g.objectPath}`);
      await rm(path.join(dest, 'files', g.objectPath), { force: true });
    }
  }
  if (!opts.dryRun) {
    await mkdir(dest, { recursive: true });
    await writeFile(manifestFile, formatManifest(manifest));
    // The wave file the migration takes: external_id and the shown pictures (previews follow by name). Only exercises
    // selected now; a shared exercise lists its source's paths.
    const shown = (id: string) => manifest.filter((m) => m.externalId === id && !m.objectPath.endsWith('-thumb.webp')).map((m) => m.objectPath);
    const wave = include.map((i) => ({ external_id: i.externalId, paths: shown(include.find((o) => o.slug === (i.sameAs ?? i.slug))!.externalId) })).filter((w) => w.paths.length > 0);
    await writeFile(path.join(dest, 'wave.json'), JSON.stringify(wave, null, 2) + '\n');
    const nameOf = new Map(allStatus.map((r) => [r.slug, r.name]));
    if (opts.namesFile) {
      await writeFile(
        opts.namesFile,
        renderNames({
          included: include.filter((i) => wave.some((w) => w.external_id === i.externalId)).map((i) => ({ name: i.name, slug: i.slug, pictures: i.pictures.length })),
          waiting: Object.entries(waitingFile.waiting).map(([slug, reason]) => ({ name: nameOf.get(slug) ?? slug, reason })),
          recheck: new Set(waitingFile.recheck),
        }),
      );
    }
    if (opts.migrationFile) await writeFile(opts.migrationFile, patchMigration(await readFile(opts.migrationFile, 'utf8'), wave));
    await writeFile(path.join(dest, 'skipped.tsv'), ['external_id\treason', ...skipped.map((s) => `${s.slug}\t${s.reason}`)].join('\n') + '\n');
  }
  const own = include.filter((i) => !i.sameAs);
  return {
    two: own.filter((i) => i.pictures.length === 2).length,
    one: own.filter((i) => i.pictures.length === 1).length,
    shared: include.length - own.length,
    added, alreadyThere, redrawn, changedDrawings, removed, skipped, totalBytes: manifest.reduce((n, m) => n + m.bytes, 0),
  };
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { library: { type: 'string' }, dest: { type: 'string' }, 'dry-run': { type: 'boolean' }, batches: { type: 'string' }, names: { type: 'string' }, migration: { type: 'string' } } });
  const home = os.homedir();
  const library = values.library ?? path.join(home, 'sovafit-ops/exercise-drawings/library-2026-12-24');
  const dest = values.dest ?? path.join(home, 'sovafit-ops/exercise-drawings/upload-red');
  if (path.resolve(dest).startsWith(path.resolve(library))) throw new Error('dest must not be inside the library (read-only)');
  const here = path.dirname(fileURLToPath(import.meta.url));
  if (path.resolve(dest).startsWith(path.resolve(here, '..'))) throw new Error('dest must be outside the repo');
  const r = await build({ library, dest, dryRun: values['dry-run'] === true, batches: values.batches?.split(',').map((b) => b.trim()), namesFile: values.names, migrationFile: values.migration });
  console.log(`Two pictures ${r.two}, one picture ${r.one}, shared ${r.shared}. Added ${r.added.length}, already there ${r.alreadyThere.length}, redrawn ${r.redrawn.length} (pictures changed: ${r.changedDrawings.length}), removed ${r.removed.length}, left out ${r.skipped.length}; ${(r.totalBytes / 1024).toFixed(0)} KB in total`);
  for (const id of r.changedDrawings) console.log(`  drawing changed since the last build: ${id}`);
  for (const s of r.skipped) console.log(`  left out ${s.slug}: ${s.reason}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
