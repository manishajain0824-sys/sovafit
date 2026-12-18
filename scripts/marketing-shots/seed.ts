// Made-up demo data for the marketing-site product shots (scripts/marketing-shots/README.md). Local Supabase only.
// Two coaches, each with their own workspace, so each picture shows exactly the clients it should:
//   Luca Bianchi ("Coach Luca"): clients Maya Reyes, Cora Lane, Leo Park (builder + Clients list shots)
//   Nora Quinn:                  client Dana Brooks (assessment, strength, weight and intake shots)
// Nothing here is real: addresses are @marketing.test, names are invented.
import { execSync } from 'node:child_process';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { serviceClient } from '../../apps/web/e2e/helpers';

export const PASSWORD = 'marketing-demo-123';
export const LUCA = { email: 'luca@marketing.test', first: 'Luca', last: 'Bianchi', workspace: 'Luca Coaching' };
export const NORA = { email: 'nora@marketing.test', first: 'Nora', last: 'Quinn', workspace: 'Nora Coaching' };
export const DANA = { email: 'dana@marketing.test', first: 'Dana', last: 'Brooks' };
const LUCA_CLIENTS = [
  { key: 'maya', email: 'maya@marketing.test', first: 'Maya', last: 'Reyes' },
  { key: 'cora', email: 'cora@marketing.test', first: 'Cora', last: 'Lane' },
  { key: 'leo', email: 'leo@marketing.test', first: 'Leo', last: 'Park' },
] as const;

export type MarketingIds = {
  luca: { coachId: string; workspaceId: string; clients: Record<'maya' | 'cora' | 'leo', string>; builderWorkoutId: string };
  nora: { coachId: string; workspaceId: string; danaId: string };
};

const LB = 0.45359237;
const must = <T>(r: { data: T; error: unknown }): NonNullable<T> => {
  if (r.error) throw r.error instanceof Error ? r.error : new Error(JSON.stringify(r.error));
  return r.data as NonNullable<T>;
};
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

async function deleteUserByEmail(admin: SupabaseClient<Database>, email: string) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) {
      must(await admin.auth.admin.deleteUser(hit.id));
      return;
    }
    if (data.users.length < 1000) return;
  }
}

async function createUser(admin: SupabaseClient<Database>, email: string, first: string, last: string): Promise<string> {
  const u = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { first_name: first, last_name: last } });
  if (u.error) throw u.error;
  return u.data.user.id;
}

async function coachWorkspace(admin: SupabaseClient<Database>, c: typeof LUCA | typeof NORA) {
  // Only a previous demo workspace (owned by this @marketing.test coach) is deleted, never a dev's own workspace of the same name.
  const owner = await admin.from('workspace_members').select('workspace_id, user_id').eq('role', 'owner');
  const demoOwner = (await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })).data.users.find((u) => u.email?.toLowerCase() === c.email);
  const ids = must(owner).filter((m) => m.user_id === demoOwner?.id).map((m) => m.workspace_id);
  if (ids.length) must(await admin.from('workspaces').delete().in('id', ids).eq('name', c.workspace));
  await deleteUserByEmail(admin, c.email);
  const coachId = await createUser(admin, c.email, c.first, c.last);
  const workspaceId = must(await admin.from('workspaces').insert({ name: c.workspace }).select('id').single()).id;
  must(await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: coachId, role: 'owner' }));
  must(await admin.from('workspace_billing').upsert({ workspace_id: workspaceId, status: 'comped', comp_reason: 'test' }, { onConflict: 'workspace_id' }));
  // The coach sees pounds, like the shots they replace.
  must(await admin.from('profiles').update({ units: 'lb' }).eq('id', coachId));
  return { coachId, workspaceId };
}

async function addClient(admin: SupabaseClient<Database>, workspaceId: string, email: string, first: string, last: string): Promise<string> {
  await deleteUserByEmail(admin, email);
  const id = await createUser(admin, email, first, last);
  must(await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: id, role: 'client' }));
  return id;
}

async function exerciseId(admin: SupabaseClient<Database>, workspaceId: string, name: string): Promise<string> {
  const r = await admin.from('exercises').select('id').eq('name', name).or(`workspace_id.is.null,workspace_id.eq.${workspaceId}`).limit(1).maybeSingle();
  if (r.data) return r.data.id;
  // Left behind on purpose: a library row (workspace_id null) that only the local demo database gets; harmless, never shipped.
  // The bench press is not in the small local exercise fixture: a library exercise made as a copy of the Barbell Squat row.
  const { id: _id, ...squat } = must(await admin.from('exercises').select('*').eq('name', 'Barbell Squat').is('workspace_id', null).limit(1).single());
  void _id;
  return must(await admin.from('exercises').insert({ ...squat, name, external_id: 'marketing_bench_press' }).select('id').single()).id;
}

type PlannedBlock = { kind?: 'straight' | 'superset'; section?: string; exercises: string[] };

/** A client's calendar workout; each block 2 sets of 8 (20 kg). */
async function plannedWorkout(
  admin: SupabaseClient<Database>,
  o: { workspaceId: string; clientId: string; name: string; scheduledOn: string; blocks: PlannedBlock[] },
): Promise<string> {
  const w = must(await admin.from('workouts').insert({ workspace_id: o.workspaceId, client_id: o.clientId, scheduled_on: o.scheduledOn, name: o.name }).select('id').single());
  const sectionIds = new Map<string, string>();
  for (const [position, b] of o.blocks.entries()) {
    if (b.section && !sectionIds.has(b.section)) sectionIds.set(b.section, crypto.randomUUID());
    const blk = must(
      await admin
        .from('workout_blocks')
        .insert({
          workout_id: w.id, workspace_id: o.workspaceId, client_id: o.clientId, position, kind: b.kind ?? 'straight',
          section_id: b.section ? sectionIds.get(b.section)! : null, section_name: b.section ?? null,
        })
        .select('id')
        .single(),
    );
    for (const [k, name] of b.exercises.entries()) {
      const we = must(
        await admin
          .from('workout_exercises')
          .insert({ block_id: blk.id, workout_id: w.id, workspace_id: o.workspaceId, client_id: o.clientId, position: k, exercise_id: await exerciseId(admin, o.workspaceId, name) })
          .select('id')
          .single(),
      );
      must(
        await admin.from('workout_sets').insert(
          [0, 1].map((p) => ({
            workout_exercise_id: we.id, workout_id: w.id, workspace_id: o.workspaceId, client_id: o.clientId, position: p,
            target_reps_min: 8, target_reps_max: 8, target_weight_kg: name === 'Bodyweight Squat' ? null : 20,
          })),
        ),
      );
    }
  }
  return w.id;
}

/** A finished (or running) workout log with one exercise: `sets` sets of reps x kg. */
async function logExercise(
  admin: SupabaseClient<Database>,
  o: { workspaceId: string; clientId: string; name: string; exercise: string; plannedWorkoutId?: string; startedAt: string; kg: number; reps: number; sets?: number; running?: boolean },
) {
  const finishedAt = o.running ? null : new Date(Date.parse(o.startedAt) + 50 * 60_000).toISOString();
  const log = must(
    await admin
      .from('workout_logs')
      .insert({
        workspace_id: o.workspaceId, client_id: o.clientId, workout_id: o.plannedWorkoutId ?? null, name: o.name, status: o.running ? 'in_progress' : 'completed',
        started_at: o.startedAt, finished_at: finishedAt, last_activity_at: finishedAt ?? o.startedAt,
      })
      .select('id')
      .single(),
  );
  const block = must(await admin.from('log_blocks').insert({ log_id: log.id, workspace_id: o.workspaceId, client_id: o.clientId, position: 0 }).select('id').single());
  const ex = must(
    await admin
      .from('log_exercises')
      .insert({ block_id: block.id, log_id: log.id, workspace_id: o.workspaceId, client_id: o.clientId, position: 0, exercise_id: await exerciseId(admin, o.workspaceId, o.exercise) })
      .select('id')
      .single(),
  );
  must(
    await admin.from('log_sets').insert(
      Array.from({ length: o.sets ?? 3 }, (_, position) => ({
        log_exercise_id: ex.id, log_id: log.id, workspace_id: o.workspaceId, client_id: o.clientId, position,
        target_reps_min: o.reps, target_reps_max: o.reps, target_weight_kg: o.kg,
        actual_reps: o.reps, actual_weight_kg: o.kg, completed_at: finishedAt ?? o.startedAt,
      })),
    ),
  );
}

/** Throws unless the database (and the app URL, when given) is on this machine: this tooling deletes users and workspaces by name. */
export function assertLocalOnly(appUrl?: string): void {
  const isLocal = (u: string | undefined) => {
    try {
      return ['127.0.0.1', 'localhost'].includes(new URL(u ?? '').hostname);
    } catch {
      return false;
    }
  };
  const db = process.env.SUPABASE_URL ?? execSync('supabase status -o env', { encoding: 'utf8' }).match(/^API_URL="?([^"\n]+)"?$/m)?.[1];
  if (!isLocal(db)) throw new Error(`marketing-shots: refusing to run, the database is not local (${db ?? 'unknown'}).`);
  if (appUrl !== undefined && !isLocal(appUrl)) throw new Error(`marketing-shots: refusing to run, the app URL is not local (${appUrl}).`);
}

/** The date the marketing page copy states for Dana's Initial assessment and flags (apps/web/src/app/marketing/page.tsx): 30 November. */
export const INITIAL_DAY = '2026-11-30';

export async function seedMarketingData(): Promise<MarketingIds> {
  assertLocalOnly();
  const admin = serviceClient();

  // ---- Luca: builder + Clients list ----
  const luca = await coachWorkspace(admin, LUCA);
  const c = {} as MarketingIds['luca']['clients'];
  for (const [i, cl] of LUCA_CLIENTS.entries()) {
    c[cl.key] = await addClient(admin, luca.workspaceId, cl.email, cl.first, cl.last);
    must(await admin.from('workspace_members').update({ created_at: new Date(Date.now() - (60 - i) * 86_400_000).toISOString() }).eq('workspace_id', luca.workspaceId).eq('user_id', c[cl.key]));
  }
  const upper = (clientId: string, scheduledOn: string) =>
    plannedWorkout(admin, {
      workspaceId: luca.workspaceId, clientId, name: 'Upper Body', scheduledOn,
      blocks: [
        { section: 'Warm-up', exercises: ['Bodyweight Squat'] },
        { section: 'Main', kind: 'superset', exercises: ['Barbell Squat', 'Dumbbell Bicep Curl'] },
      ],
    });
  // The builder picture: Maya's workout on the next Thursday.
  const thursday = (() => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + ((4 - d.getUTCDay() + 7) % 7 || 7));
    return d.toISOString().slice(0, 10);
  })();
  const builderWorkoutId = await upper(c.maya, thursday);
  // Clients list: Maya on track (100%), Cora on track and training now, Leo with two missed workouts.
  const mon = day(-((new Date().getUTCDay() + 6) % 7));
  const mayaLower = await plannedWorkout(admin, { workspaceId: luca.workspaceId, clientId: c.maya, name: 'Lower Body', scheduledOn: day(-1), blocks: [{ exercises: ['Barbell Squat'] }] });
  const mayaUpper = await plannedWorkout(admin, { workspaceId: luca.workspaceId, clientId: c.maya, name: 'Upper Body', scheduledOn: mon, blocks: [{ exercises: ['Pushups'] }] });
  await logExercise(admin, { workspaceId: luca.workspaceId, clientId: c.maya, plannedWorkoutId: mayaLower, name: 'Lower Body', exercise: 'Barbell Squat', startedAt: `${day(-1)}T08:00:00Z`, kg: 60, reps: 8 });
  await logExercise(admin, { workspaceId: luca.workspaceId, clientId: c.maya, plannedWorkoutId: mayaUpper, name: 'Upper Body', exercise: 'Pushups', startedAt: `${mon}T08:00:00Z`, kg: 0, reps: 12 });
  const coraFull = await plannedWorkout(admin, { workspaceId: luca.workspaceId, clientId: c.cora, name: 'Full Body', scheduledOn: day(-2), blocks: [{ exercises: ['Barbell Deadlift'] }] });
  await logExercise(admin, { workspaceId: luca.workspaceId, clientId: c.cora, plannedWorkoutId: coraFull, name: 'Full Body', exercise: 'Barbell Deadlift', startedAt: `${day(-2)}T08:00:00Z`, kg: 70, reps: 8 });
  await logExercise(admin, { workspaceId: luca.workspaceId, clientId: c.cora, name: 'Lower Body', exercise: 'Barbell Squat', startedAt: new Date(Date.now() - 20 * 60_000).toISOString(), kg: 50, reps: 8, sets: 1, running: true });
  await plannedWorkout(admin, { workspaceId: luca.workspaceId, clientId: c.cora, name: 'Lower Body', scheduledOn: day(3), blocks: [{ exercises: ['Barbell Squat'] }] });
  for (const off of [-4, -3]) await plannedWorkout(admin, { workspaceId: luca.workspaceId, clientId: c.leo, name: 'Legs A', scheduledOn: day(off), blocks: [{ exercises: ['Barbell Squat'] }] });
  await plannedWorkout(admin, { workspaceId: luca.workspaceId, clientId: c.leo, name: 'Legs A', scheduledOn: day(4), blocks: [{ exercises: ['Barbell Squat'] }] });
  await upper(c.cora, day(5));
  // "New value" on Maya: a weigh-in she entered herself.
  must(await admin.from('body_metrics').insert({ workspace_id: luca.workspaceId, client_id: c.maya, metric_key: 'weight_kg', value: 62.4, measured_on: day(0), source: 'manual', entered_by_role: 'client' }));

  // ---- Nora: Dana ----
  const nora = await coachWorkspace(admin, NORA);
  const dana = await addClient(admin, nora.workspaceId, DANA.email, DANA.first, DANA.last);
  must(await admin.from('workspace_members').update({ created_at: new Date(Date.now() - 45 * 86_400_000).toISOString() }).eq('workspace_id', nora.workspaceId).eq('user_id', dana));
  // Strength (shown in lb): deadlift 220 x 10 (was heavier), bench 100 x 6 (up), squat 88 x 5 (was heavier).
  const strength: [string, string, number, number, number][] = [
    ['Barbell Deadlift', 'Lower Body', 225 * LB, 8, 20],
    ['Barbell Deadlift', 'Lower Body', 220 * LB, 10, 14],
    ['Barbell Bench Press - Medium Grip', 'Upper Body', 90 * LB, 6, 20],
    ['Barbell Bench Press - Medium Grip', 'Upper Body', 100 * LB, 6, 13],
    ['Barbell Squat', 'Lower Body', 95 * LB, 5, 21],
    ['Barbell Squat', 'Lower Body', 88 * LB, 5, 12],
  ];
  for (const [exercise, name, kg, reps, ago] of strength) {
    await logExercise(admin, { workspaceId: nora.workspaceId, clientId: dana, name, exercise, startedAt: `${day(-ago)}T08:00:00Z`, kg: Math.round(kg * 100) / 100, reps });
  }
  // Weight: 180.0 lb a week ago, 178.5 lb yesterday, logged by Dana.
  for (const [lb, ago] of [[180, 362], [179.2, 180], [178.5, 1]] as const) {
    must(await admin.from('body_metrics').insert({ workspace_id: nora.workspaceId, client_id: dana, metric_key: 'weight_kg', value: Math.round(lb * LB * 100) / 100, measured_on: day(-ago), source: 'manual', entered_by_role: 'client' }));
  }
  return { luca: { coachId: luca.coachId, workspaceId: luca.workspaceId, clients: c, builderWorkoutId }, nora: { coachId: nora.coachId, workspaceId: nora.workspaceId, danaId: dana } };
}
