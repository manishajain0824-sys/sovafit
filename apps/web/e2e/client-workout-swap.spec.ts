import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { expect, test, type Page } from '@playwright/test';
import type { Database } from '@caltracker/shared';

type SaveDoc = Database['public']['Functions']['save_workout_log']['Args']['p_doc'];
import { demoWorkspace, unique } from './assign-helpers';
import { serviceClient, signInAsCoach } from './helpers';
import { SIZES, auditInPage } from './ui-audit-rules';
import type { Size } from './ui-audit-allowlist';

// Swap today's workout (approved swap mockup): the coach's switch on the client's Settings tab at phone, iPad and
// desktop sizes (off by default, saves at once, survives a reload), and what the coach sees once the client swapped.
// Screenshots go to SWAP_SHOTS_DIR when it is set.

const admin = serviceClient();
const SHOTS = process.env.SWAP_SHOTS_DIR;
const cleanup: (() => PromiseLike<unknown>)[] = [];
test.afterAll(async () => {
  for (const c of cleanup.reverse()) await c();
});

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

async function audit(page: Page, size: Size) {
  const result = await page.evaluate(auditInPage, { minTarget: size === 'desktop' ? 24 : 44, allow: [{ i: 0, rule: 'logo' }] });
  expect(result.found.map((f) => `${f.rule}: ${f.detail}`)).toEqual([]);
}

async function newClient(workspaceId: string, firstName: string) {
  const email = `swap-${unique()}@example.com`;
  const user = await admin.auth.admin.createUser({
    email,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: firstName, last_name: `Swap ${unique()}` },
  });
  if (user.error) throw user.error;
  const id = user.data.user.id;
  cleanup.push(() => admin.auth.admin.deleteUser(id));
  const member = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: id, role: 'client' });
  if (member.error) throw member.error;
  return { id, email };
}

for (const { size, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);

    test('the coach lets a client swap today’s workout from their Settings tab', async ({ page }) => {
      const workspaceId = await demoWorkspace(admin);
      const client = await newClient(workspaceId, 'Rushil');
      await signInAsCoach(page);
      await page.goto(`/clients/${client.id}/settings`);

      const card = page.getByTestId('training-settings');
      await expect(card.getByRole('heading', { name: 'Training' })).toBeVisible();
      const sw = page.getByRole('switch', { name: 'Let Rushil swap today’s workout or build their own' });
      await expect(sw).toHaveAttribute('aria-checked', 'false');
      // Above Remove client.
      const remove = page.getByRole('heading', { name: 'Remove client' });
      const [swapBox, removeBox] = [await card.boundingBox(), await remove.boundingBox()];
      expect(swapBox!.y).toBeLessThan(removeBox!.y);
      await audit(page, size);
      await shot(page, `settings-${size}-off`);

      await sw.click();
      await expect(sw).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('workout-swap-status')).toHaveText('Saved');
      const row = await admin.from('client_settings').select('allow_workout_swap').eq('user_id', client.id).single();
      expect(row.data?.allow_workout_swap).toBe(true);
      await shot(page, `settings-${size}-on`);

      await page.reload();
      await expect(page.getByRole('switch', { name: /swap today’s workout/ })).toHaveAttribute('aria-checked', 'true');
      await page.getByRole('switch', { name: /swap today’s workout/ }).click();
      await expect(page.getByTestId('workout-swap-status')).toHaveText('Saved');
      const off = await admin.from('client_settings').select('allow_workout_swap').eq('user_id', client.id).single();
      expect(off.data?.allow_workout_swap).toBe(false);
    });
  });
}

test('a swapped workout shows the coach what was done instead, in Activity and on the Training tab', async ({ page }) => {
  test.slow();
  const workspaceId = await demoWorkspace(admin);
  const client = await newClient(workspaceId, 'Vera');
  const today = new Date().toISOString().slice(0, 10);
  const planned = await admin
    .from('workouts')
    .insert({ workspace_id: workspaceId, client_id: client.id, scheduled_on: today, name: `Corrective ${unique()}` })
    .select('id, name')
    .single();
  if (planned.error) throw planned.error;
  const on = await admin.from('client_settings').insert({ workspace_id: workspaceId, user_id: client.id, allow_workout_swap: true });
  if (on.error) throw on.error;
  const exercise = await admin.from('exercises').select('id, name').is('workspace_id', null).limit(1).single();
  if (exercise.error) throw exercise.error;

  // The client, as the new iPhone build does: a past workout done again instead of today's, with the "swap" key.
  const phone = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const signedIn = await phone.auth.signInWithPassword({ email: client.email, password: 'client-password-123' });
  if (signedIn.error) throw signedIn.error;
  const now = new Date().toISOString();
  const doc = {
    id: randomUUID(),
    workoutId: null,
    name: 'Monday Upper',
    status: 'completed',
    startedAt: new Date(Date.now() - 40 * 60_000).toISOString(),
    finishedAt: now,
    lastActivityAt: now,
    autoFinished: false,
    revision: 1,
    notes: null,
    sections: [],
    swap: { replacesWorkoutId: planned.data.id, kind: 'past' },
    blocks: [
      {
        id: randomUUID(),
        sectionId: null,
        pickedExerciseId: null,
        kind: 'straight',
        exercises: [
          {
            id: randomUUID(),
            exerciseId: exercise.data.id,
            exerciseName: exercise.data.name,
            trackingType: 'weight_reps',
            plannedWorkoutExerciseId: null,
            swappedFromExerciseId: null,
            note: null,
            sets: [
              {
                id: randomUUID(),
                setType: 'normal',
                target: { repsMin: 8, repsMax: 8, weightKg: null, durationS: null, distanceM: null, toFailure: false, restSeconds: 90 },
                actualReps: 8,
                actualWeightKg: 40,
                actualDurationS: null,
                actualDistanceM: null,
                completedAt: now,
              },
            ],
          },
        ],
      },
    ],
  };
  const saved = await phone.rpc('save_workout_log', { p_doc: doc as unknown as SaveDoc });
  if (saved.error) throw saved.error;
  const stored = await admin.from('workout_logs').select('replaces_workout_id, swap_kind').eq('id', doc.id).single();
  expect(stored.data).toEqual({ replaces_workout_id: planned.data.id, swap_kind: 'past' });

  await signInAsCoach(page);
  await page.goto(`/activity?client=${client.id}`);
  await expect(page.getByText(`Swapped ${planned.data.name} for Monday Upper`)).toBeVisible();
  await shot(page, 'coach-activity-swapped');

  await page.goto(`/clients/${client.id}/training?view=1w`);
  await expect(page.getByText(`Swapped ${planned.data.name} for Monday Upper`).first()).toBeVisible();
  await expect(page.getByText('Swapped by client').first()).toBeVisible();
  await shot(page, 'coach-training-swapped');
});
