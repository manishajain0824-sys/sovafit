import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { toKg, WorkoutLogDoc, type Database } from '@caltracker/shared';
import hevyMap from './hevy-exercise-map.json';

/**
 * One-time import of a client's past workouts from a Hevy-style CSV, as FINISHED history with NO stickers.
 *   pnpm import:hevy --client <uuid> --csv <file>            dry run: counts and unmatched names, writes nothing
 *   pnpm import:hevy --client <uuid> --csv <file> --apply    writes (local or staging only; refuses production)
 *
 * Save path: the log goes through the client's own save_workout_log (a one-time sign-in link for that client), so every
 * save rule applies. It never calls award-workout and never writes awards, sticker_awards, personal_records or
 * award_bonus_queue. The award catch-up job (every 15 minutes) would otherwise award every finished log that has no award,
 * so each imported log is also marked done for it with mark_logs_not_awardable (migration 20261225000000). The run ends by
 * checking that none of the logs has an award. award_inputs still counts these logs as prior history, so his future
 * personal bests are real. Safe to run again: a log that is already saved is left alone (its ids come from the data).
 */

export type TrackingType = 'weight_reps' | 'reps' | 'time' | 'distance';
export interface LibraryExercise { id: string; name: string; trackingType: TrackingType }
export type CsvRow = Record<string, string>;
export interface HevyMap { library: Record<string, string>; halveWeight: string[] }

const NAMESPACE = 'b3f1c5a0-6d1e-4f6a-9a53-7f0c2d4e8a11';
const MILES_TO_M = 1609.344;

/** RFC 4180 CSV with a header row: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): CsvRow[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  const [head, ...body] = rows;
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

/** Deterministic UUID (v5, SHA-1) so a second run produces the same ids and finds the log already saved. */
export function uuidV5(name: string, namespace = NAMESPACE): string {
  const ns = Buffer.from(namespace.replace(/-/g, ''), 'hex');
  const h = createHash('sha1').update(ns).update(name).digest();
  h[6] = (h[6]! & 0x0f) | 0x50;
  h[8] = (h[8]! & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "22 Dec 2026, 17:41" read as wall-clock time in `timeZone` -> an ISO instant (UTC, "Z"). */
export function hevyTimeToIso(text: string, timeZone: string): string {
  const m = /^(\d{1,2}) ([A-Za-z]{3}) (\d{4}), (\d{1,2}):(\d{2})$/.exec(text.trim());
  const mon = m ? MONTHS.indexOf(m[2]!.toLowerCase()) : -1;
  if (!m || mon < 0) throw new Error(`Unreadable time: "${text}"`);
  const wall = Date.UTC(+m[3]!, mon, +m[1]!, +m[4]!, +m[5]!);
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  const offsetAt = (t: number) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, +x.value]));
    return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute) - t;
  };
  let t = wall - offsetAt(wall);
  t = wall - offsetAt(t);
  return new Date(t).toISOString();
}

export interface SessionData { title: string; start: string; end: string; rows: CsvRow[] }

/** Groups rows into sessions (title + start time), keeping the CSV order. */
export function groupSessions(rows: CsvRow[]): SessionData[] {
  const map = new Map<string, SessionData>();
  for (const r of rows) {
    const key = `${r.title}|${r.start_time}`;
    let s = map.get(key);
    if (!s) { s = { title: r.title ?? '', start: r.start_time ?? '', end: r.end_time || r.start_time || '', rows: [] }; map.set(key, s); }
    s.rows.push(r);
  }
  return [...map.values()];
}

export type Resolution = { kind: 'matched'; exercise: LibraryExercise; how: 'mapping' | 'exact' } | { kind: 'unmatched'; reason: 'not_in_library' | 'ambiguous' | 'no_mapping' };

/** Mapping file first; else an exact (case-insensitive) library name that is unique. Anything else is unmatched. */
export function resolveExercise(hevyName: string, library: LibraryExercise[], map: HevyMap): Resolution {
  const target = map.library[hevyName];
  const wanted = (target ?? hevyName).trim().toLowerCase();
  const hits = library.filter((e) => e.name.trim().toLowerCase() === wanted);
  if (hits.length === 1) return { kind: 'matched', exercise: hits[0]!, how: target ? 'mapping' : 'exact' };
  if (hits.length > 1) return { kind: 'unmatched', reason: 'ambiguous' };
  return { kind: 'unmatched', reason: target ? 'not_in_library' : 'no_mapping' };
}

const num = (v: string | undefined): number | null => {
  if (v === undefined || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** The numbers one CSV row gives for an exercise of this tracking type; null when the row has none to log. */
export function setNumbers(row: CsvRow, tracking: TrackingType, halve: boolean) {
  const reps = num(row.reps);
  const lbs = num(row.weight_lbs);
  const secs = num(row.duration_seconds);
  const miles = num(row.distance_miles);
  const base = { actualReps: null as number | null, actualWeightKg: null as number | null, actualDurationS: null as number | null, actualDistanceM: null as number | null };
  if (tracking === 'weight_reps') {
    if (reps === null || reps < 1) return null;
    return { ...base, actualReps: Math.round(reps), actualWeightKg: lbs === null ? null : toKg(halve ? lbs / 2 : lbs, 'lb') };
  }
  if (tracking === 'reps') return reps !== null && reps >= 1 ? { ...base, actualReps: Math.round(reps) } : null;
  if (tracking === 'time') return secs !== null && secs >= 1 ? { ...base, actualDurationS: Math.round(secs) } : null;
  if (miles === null || miles <= 0) return null;
  return { ...base, actualDistanceM: Math.round(miles * MILES_TO_M * 10) / 10, actualDurationS: secs !== null && secs >= 1 ? Math.round(secs) : null };
}

const emptyTarget = { repsMin: null, repsMax: null, weightKg: null, durationS: null, distanceM: null, inclinePct: null, level: null, toFailure: false, restSeconds: null } as const;

export interface BuiltSession { doc: WorkoutLogDoc; sets: number; skipped: Record<string, number> }

/** The finished log for one session. Exercises that don't resolve, and sets with nothing to log, are left out and counted. */
export function buildLogDoc(s: SessionData, clientId: string, library: LibraryExercise[], map: HevyMap, timeZone: string): BuiltSession | null {
  const logId = uuidV5(`${clientId}|${s.title}|${s.start}`);
  const startedAt = hevyTimeToIso(s.start, timeZone);
  const finishedAt = hevyTimeToIso(s.end, timeZone);
  const t0 = Date.parse(startedAt);
  const span = Math.max(Date.parse(finishedAt) - t0, 60_000);
  const halve = new Set(map.halveWeight);
  const order: string[] = [];
  const byName = new Map<string, CsvRow[]>();
  for (const r of s.rows) {
    const n = r.exercise_title ?? '';
    if (!byName.has(n)) { byName.set(n, []); order.push(n); }
    byName.get(n)!.push(r);
  }
  const skipped: Record<string, number> = {};
  const todo: { name: string; ex: LibraryExercise; rows: ReturnType<typeof setNumbers>[] }[] = [];
  for (const name of order) {
    const res = resolveExercise(name, library, map);
    const rows = byName.get(name)!;
    if (res.kind === 'unmatched') { skipped[name] = (skipped[name] ?? 0) + rows.length; continue; }
    const sets = rows.map((r) => setNumbers(r, res.exercise.trackingType, halve.has(name))).filter((x) => x !== null);
    if (sets.length === 0) { skipped[name] = (skipped[name] ?? 0) + rows.length; continue; }
    todo.push({ name, ex: res.exercise, rows: sets });
  }
  const total = todo.reduce((n, t) => n + t.rows.length, 0);
  if (total === 0) return null;
  let done = 0;
  const blocks = todo.map((t, bi) => ({
    id: uuidV5(`${logId}|b${bi}`),
    sectionId: null,
    pickedExerciseId: null,
    kind: 'straight' as const,
    exercises: [{
      id: uuidV5(`${logId}|b${bi}|e`),
      exerciseId: t.ex.id,
      exerciseName: t.ex.name,
      trackingType: t.ex.trackingType,
      plannedWorkoutExerciseId: null,
      swappedFromExerciseId: null,
      note: null,
      substituteId: null,
      substituteOptions: [],
      sets: t.rows.map((n, si) => {
        done += 1;
        return {
          id: uuidV5(`${logId}|b${bi}|s${si}`),
          setType: 'normal' as const,
          target: { ...emptyTarget },
          ...n!,
          actualInclinePct: null,
          actualLevel: null,
          completedAt: new Date(t0 + Math.round((span * done) / total)).toISOString(),
        };
      }),
    }],
  }));
  const name = s.title.trim() === 'Leg' ? 'Legs' : s.title.trim() || 'Workout';
  const doc = WorkoutLogDoc.parse({
    id: logId, workoutId: null, name, status: 'completed', startedAt, finishedAt, lastActivityAt: finishedAt,
    autoFinished: false, revision: 1, notes: null, sections: [], blocks,
  });
  return { doc, sets: total, skipped };
}

export interface Plan { built: BuiltSession[]; unmatched: Record<string, number>; exact: string[]; emptySessions: number }

export function planImport(rows: CsvRow[], clientId: string, library: LibraryExercise[], map: HevyMap, timeZone: string): Plan {
  const built: BuiltSession[] = [];
  const unmatched: Record<string, number> = {};
  let emptySessions = 0;
  for (const s of groupSessions(rows)) {
    const b = buildLogDoc(s, clientId, library, map, timeZone);
    if (!b) { emptySessions += 1; }
    else built.push(b);
    const skipped = b ? b.skipped : Object.fromEntries(s.rows.map((r) => [r.exercise_title ?? '', 1]));
    for (const [n, c] of Object.entries(skipped)) unmatched[n] = (unmatched[n] ?? 0) + c;
  }
  const exact = [...new Set(rows.map((r) => r.exercise_title ?? ''))]
    .filter((n) => { const r = resolveExercise(n, library, map); return r.kind === 'matched' && r.how === 'exact'; });
  return { built, unmatched, exact, emptySessions };
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { client: { type: 'string' }, csv: { type: 'string' }, apply: { type: 'boolean', default: false } } });
  if (!values.client || !values.csv) throw new Error('Usage: import-hevy-history --client <uuid> --csv <file> [--apply]');
  // Refuses production (shared guard), before anything is read from the database.
  execFileSync('bash', [fileURLToPath(new URL('./assert-not-production.sh', import.meta.url))], { stdio: 'inherit' });
  const url = requireEnv('SUPABASE_URL');
  const admin = createClient<Database>(url, process.env.SUPABASE_SECRET_KEY ?? requireEnv('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
  const clientId = values.client;

  const { data: member, error: me } = await admin.from('workspace_members').select('workspace_id').eq('user_id', clientId).eq('role', 'client');
  if (me) throw me;
  if (member?.length !== 1) throw new Error(`Expected the client in exactly one workspace, found ${member?.length ?? 0}.`);
  const workspaceId = member[0]!.workspace_id;
  const { data: prof } = await admin.from('profiles').select('time_zone').eq('id', clientId).single();
  const timeZone = prof?.time_zone || 'UTC';
  const { data: ex, error: xe } = await admin.from('exercises').select('id, name, tracking_type, workspace_id').or(`workspace_id.is.null,workspace_id.eq.${workspaceId}`).limit(5000);
  if (xe) throw xe;
  const library: LibraryExercise[] = (ex ?? []).map((e) => ({ id: e.id, name: e.name, trackingType: e.tracking_type as TrackingType }));

  const plan = planImport(parseCsv(readFileSync(values.csv, 'utf8')), clientId, library, hevyMap, timeZone);
  const ids = plan.built.map((b) => b.doc.id);
  const { data: have } = await admin.from('workout_logs').select('id').in('id', ids);
  const already = new Set((have ?? []).map((l) => l.id));
  const sets = plan.built.reduce((n, b) => n + b.sets, 0);
  console.log(`${values.apply ? 'APPLY' : 'DRY RUN'}: ${plan.built.length} sessions (${sets} sets), time zone ${timeZone}, ${already.size} already imported`);
  console.log(`Matched by exact library name (check these): ${plan.exact.join(', ') || 'none'}`);
  const un = Object.entries(plan.unmatched).sort((a, b) => b[1] - a[1]);
  console.log(`Unmatched (not imported): ${un.length ? un.map(([n, c]) => `${n} (${c} rows)`).join('; ') : 'none'}`);
  if (!values.apply) return;

  const anon = process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY ?? requireEnv('SUPABASE_ANON_KEY');
  const { data: u, error: ue } = await admin.auth.admin.getUserById(clientId);
  if (ue || !u.user.email) throw new Error('The client has no email to sign in with.');
  const { data: link, error: le } = await admin.auth.admin.generateLink({ type: 'magiclink', email: u.user.email });
  if (le) throw le;
  const asClient = createClient<Database>(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: ve } = await asClient.auth.verifyOtp({ email: u.user.email, token: link.properties.email_otp, type: 'magiclink' });
  if (ve) throw ve;

  let saved = 0;
  for (const b of plan.built) {
    if (!already.has(b.doc.id)) {
      const { data, error } = await asClient.rpc('save_workout_log', { p_doc: b.doc as never });
      if (error) throw new Error(`save_workout_log ${b.doc.name} ${b.doc.startedAt}: ${error.message}`);
      if ((data as { applied?: boolean } | null)?.applied !== true) throw new Error(`Not applied: ${b.doc.name} ${b.doc.startedAt}`);
      saved += 1;
    }
    // Every run, also for logs saved before: keeps the award catch-up job away from them.
    const { error: me2 } = await admin.rpc('mark_logs_not_awardable', { p_log_ids: [b.doc.id] });
    if (me2) throw me2;
  }
  const { data: awarded } = await admin.from('awards').select('log_id').in('log_id', ids);
  const count = awarded?.length ?? 0;
  console.log(`Saved ${saved} new logs, ${plan.built.length - saved} were already there. Awards on these logs: ${count} (must be 0).`);
  if (count) throw new Error('Some imported logs have an award.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
