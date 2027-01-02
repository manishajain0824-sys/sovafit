import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { seedLog, serviceClient, signInAsCoach } from './helpers';

// A finished AMRAP on the coach website: rounds and stored totals, never sets.
const admin = serviceClient();
let logId = '';

test.afterAll(async () => {
  if (logId) await admin.from('workout_logs').delete().eq('id', logId);
});

test('the coach reads a finished AMRAP as rounds, not sets', async ({ page }) => {
  const users = await admin.auth.admin.listUsers({ perPage: 1000 });
  const clientId = users.data.users.find((u) => u.email === 'client@demo.local')!.id;
  const ws = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (ws.error) throw ws.error;
  const workspaceId = ws.data.id;
  const startedAt = new Date(Date.now() - 30 * 60_000).toISOString();
  const name = `Cindy ${Date.now()}`;
  logId = await seedLog(admin, { workspaceId, clientId, name, startedAt, blocks: [] });

  const block = randomUUID();
  const owner = { log_id: logId, workspace_id: workspaceId, client_id: clientId };
  const must = (r: { error: { message: string } | null }) => {
    if (r.error) throw new Error(r.error.message);
  };
  must(
    await admin.from('log_blocks').insert({
      ...owner, id: block, position: 0, kind: 'superset', amrap_seconds: 1200, amrap_name: 'Cindy', amrap_rounds: 2,
      amrap_state: { startedAt: 1, runAt: null, bankedMs: 1_200_000, laps: [{ ms: 84_000, reps: [5, 10] }, { ms: 134_000, reps: [5, 10] }], roundReps: null, endedAt: 2, savedAt: 2 },
    }),
  );
  for (const [position, [exercise, reps]] of ([['Pushups', 5], ['Barbell Squat', 10]] as const).entries()) {
    const ex = await admin.from('exercises').select('id').eq('name', exercise).is('workspace_id', null).limit(1).single();
    if (ex.error) throw ex.error;
    const id = randomUUID();
    must(await admin.from('log_exercises').insert({ ...owner, id, block_id: block, position, exercise_id: ex.data.id }));
    must(await admin.from('log_sets').insert({ ...owner, log_exercise_id: id, position: 0, target_reps_min: reps, target_reps_max: reps, actual_reps: reps * 2, completed_at: startedAt }));
  }

  await signInAsCoach(page);
  await page.goto(`/clients/${clientId}/logs/${logId}`);
  const table = page.getByRole('table', { name: 'AMRAP · 20 min · Cindy' });
  await expect(table).toBeVisible();
  await expect(table.getByRole('row', { name: /Pushups 5 reps 10 reps/ })).toBeVisible();
  await expect(page.getByText('Round times: 1:24 · 0:50')).toBeVisible();
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: /^2 rounds$/ })).toBeVisible();
  await expect(page.getByRole('main').getByText(/\d+ sets?\b/)).toHaveCount(0);
});
