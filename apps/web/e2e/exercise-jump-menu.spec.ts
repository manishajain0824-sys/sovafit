import { expect, test, type Locator, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  addSection,
  addStraightBlock,
  addSubstitute,
  addSuperset,
  completeSetWith,
  emptyWorkout,
  startLogFromWorkout,
  type Database,
  type WorkoutDoc,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { expectHome, fillSignIn, serviceClient } from './helpers';

// "Exercises · N of M" while the coach logs a client's workout live on Training now (head coach's report, iPad, 5 Dec):
// a workout like his (a superset, a "1 sub" exercise, a Finisher section), taken over from the client's phone with a
// second client training at the same time. Each kind of row, tapped (iPad) or clicked (desktop), shows that exercise and
// closes the list. JM_SHOTS=<dir> saves screenshots.
const admin = serviceClient();
const PASSWORD = 'jump-menu-password-123';
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const uuid = () => crypto.randomUUID();
const created: { users: string[]; workspaces: string[] } = { users: [], workspaces: [] };
const SHOTS = process.env.JM_SHOTS;

test.afterAll(async () => {
  for (const id of created.workspaces) await admin.from('workspaces').delete().eq('id', id);
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
});

async function newUser(firstName: string, lastName: string) {
  const email = `jump-menu-${firstName.toLowerCase()}-${unique()}@example.com`;
  const u = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { first_name: firstName, last_name: lastName } });
  if (u.error) throw u.error;
  created.users.push(u.data.user.id);
  return { id: u.data.user.id, email };
}

async function newCoach(page: Page) {
  const coach = await newUser('Coach', `Jump${unique()}`);
  const ws = await admin.from('workspaces').insert({ name: `Jump Menu Gym ${unique()}` }).select('id').single();
  if (ws.error) throw ws.error;
  created.workspaces.push(ws.data.id);
  const owner = await admin.from('workspace_members').insert({ workspace_id: ws.data.id, user_id: coach.id, role: 'owner' });
  if (owner.error) throw owner.error;
  await fillSignIn(page, coach.email, PASSWORD);
  await expectHome(page);
  return { id: coach.id, workspaceId: ws.data.id };
}

async function newClient(workspaceId: string, firstName: string, lastName: string) {
  const user = await newUser(firstName, lastName);
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: user.id, role: 'client' });
  if (m.error) throw m.error;
  const phone = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const signedIn = await phone.auth.signInWithPassword({ email: user.email, password: PASSWORD });
  if (signedIn.error) throw signedIn.error;
  return { id: user.id, phone };
}

async function pick(name: string) {
  const r = await admin.from('exercises').select('id, name, tracking_type').eq('name', name).is('workspace_id', null).limit(1).single();
  if (r.error) throw r.error;
  return { id: r.data.id, name: r.data.name, trackingType: r.data.tracking_type };
}

/** Eight pages, as in the report: straight, superset, one with a substitute ("1 sub"), superset, two straight, then a Finisher of two. */
async function lowerBody(name: string): Promise<WorkoutDoc> {
  const [plank, rope, pushups, bwSquat, squat, deadlift, butterfly, pullups, curl, cable] = await Promise.all(
    ['Plank', 'Rope Jumping', 'Pushups', 'Bodyweight Squat', 'Barbell Squat', 'Barbell Deadlift', 'Butterfly', 'Pullups', 'Dumbbell Bicep Curl', 'Cable Crossover'].map(pick),
  );
  let d = emptyWorkout(uuid, name);
  d = addStraightBlock(d, plank!, uuid, 3);
  d = addSuperset(d, [rope!, pushups!], uuid, 3);
  d = addStraightBlock(d, bwSquat!, uuid, 3);
  const subBlock = d.blocks[2]!;
  d = addSubstitute(d, subBlock.id, subBlock.exercises[0]!.id, squat!, uuid);
  d = addSuperset(d, [deadlift!, butterfly!], uuid, 3);
  d = addStraightBlock(d, pullups!, uuid, 3);
  d = addStraightBlock(d, squat!, uuid, 3);
  d = addSection(d, 'Finisher', uuid);
  d = addStraightBlock(d, curl!, uuid, 3);
  d = addStraightBlock(d, cable!, uuid, 3);
  return d;
}

async function onCalendar(page: Page, workspaceId: string, clientId: string, workout: WorkoutDoc) {
  const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date()));
  const w = await admin.from('workouts').insert({ id: workout.id, workspace_id: workspaceId, client_id: clientId, scheduled_on: today, name: workout.name });
  if (w.error) throw w.error;
}

/** A workout in progress on a client's phone, saved as the phone saves it. */
function phoneLog(phone: SupabaseClient<Database>, workout: WorkoutDoc) {
  let doc: WorkoutLogDoc = { ...startLogFromWorkout(workout, uuid, new Date(Date.now() - 20 * 60_000).toISOString()), revision: 1 };
  return {
    get id() {
      return doc.id;
    },
    async save() {
      const r = await phone.rpc('save_workout_log', { p_doc: doc as never });
      if (r.error) throw r.error;
    },
    tick(exercise: string, count: number) {
      const ex = doc.blocks.flatMap((b) => b.exercises).find((e) => e.exerciseName === exercise)!;
      for (const s of ex.sets.filter((x) => x.completedAt === null).slice(0, count)) {
        doc = completeSetWith(doc, s.id, { weightKg: s.target.weightKg, reps: s.target.repsMax ?? 10, durationS: s.target.durationS ?? (ex.trackingType === 'time' ? 30 : null), distanceM: null }, new Date().toISOString());
      }
      doc = { ...doc, revision: doc.revision + 1 };
      return this;
    },
  };
}

async function shoot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png` });
}

const MODES = [
  { name: 'ipad-touch-dark', viewport: { width: 820, height: 1180 }, hasTouch: true, colorScheme: 'dark' as const },
  { name: 'desktop-mouse', viewport: { width: 1440, height: 900 }, hasTouch: false, colorScheme: 'light' as const },
];

for (const m of MODES) {
  test.describe(m.name, () => {
    test.use({ viewport: m.viewport, hasTouch: m.hasTouch, colorScheme: m.colorScheme });

    test(`Exercises · N of M jumps to the row picked, of every kind, and closes (${m.name})`, async ({ page }) => {
      test.slow();
      const press = (l: Locator) => (m.hasTouch ? l.tap() : l.click());
      const coach = await newCoach(page);
      if (m.colorScheme === 'dark') await page.context().addCookies([{ name: 'ct-theme', value: 'dark', url: test.info().project.use.baseURL! }]);
      const parv = await newClient(coach.workspaceId, 'Parv', 'Sample');
      const vai = await newClient(coach.workspaceId, 'Vaishali', 'Sample');

      // Parv started on his phone and did the superset and the "1 sub" exercise.
      const workout = await lowerBody('Lower with Parv');
      await onCalendar(page, coach.workspaceId, parv.id, workout);
      const parvLog = phoneLog(parv.phone, workout);
      parvLog.tick('Rope Jumping', 3).tick('Pushups', 3).tick('Bodyweight Squat', 3);
      await parvLog.save();
      // Vaishali trains on her phone at the same time (Training now shows both).
      const vWorkout = await lowerBody('Vaishali legs');
      await onCalendar(page, coach.workspaceId, vai.id, vWorkout);
      const vaiLog = phoneLog(vai.phone, vWorkout);
      vaiLog.tick('Plank', 1);
      await vaiLog.save();

      // The coach takes over Parv's session.
      await page.goto(`/clients/${parv.id}/logs/${parvLog.id}`);
      await press(page.getByRole('button', { name: 'Take over' }));
      await expect(page.getByRole('button', { name: 'Finish session' })).toBeVisible();
      // The logger opens in place (a move to another address mounted a second logger, which reset the screen).
      await expect(page).toHaveURL(new RegExp(`/clients/${parv.id}/logs/${parvLog.id}$`));
      await expect(page.getByRole('tablist').getByRole('tab')).toHaveCount(2);

      const menuButton = page.getByRole('button', { name: /^Exercises · \d+ of 8/ });
      const list = page.getByRole('dialog', { name: 'Exercises' });
      await expect(menuButton).toHaveAccessibleName(/^Exercises · 1 of 8/);
      await expect(page.getByRole('heading', { level: 2, name: 'Plank' })).toBeVisible();

      type Row = { row: RegExp; heading: string; at: number };
      const jumpThrough = async (rows: Row[], during?: (i: number) => Promise<void>) => {
        for (const [i, r] of rows.entries()) {
          await press(menuButton);
          await expect(list).toBeVisible();
          await during?.(i);
          await press(list.getByRole('button', { name: r.row }));
          await expect(list).toHaveCount(0);
          await expect(menuButton).toHaveAccessibleName(new RegExp(`^Exercises · ${r.at} of 8`));
          await expect(page.getByRole('heading', { level: 2, name: r.heading })).toBeVisible();
          await expect(page.locator(`#pane-${parvLog.id} h2:visible`).first()).toHaveText(r.heading);
        }
      };

      // Every kind of row: a superset, the "1 sub" exercise, the Finisher's, the last, and back to the first.
      await jumpThrough(
        [
          { row: /^Rope Jumping \+ Pushups/, heading: 'Superset · 3 rounds', at: 2 },
          { row: /^Bodyweight Squat/, heading: 'Bodyweight Squat', at: 3 },
          { row: /^Dumbbell Bicep Curl/, heading: 'Dumbbell Bicep Curl', at: 7 },
          { row: /^Cable Crossover/, heading: 'Cable Crossover', at: 8 },
          { row: /^Barbell Deadlift \+ Butterfly/, heading: 'Superset · 3 rounds', at: 4 },
          { row: /^Pullups/, heading: 'Pullups', at: 5 },
          { row: /^Plank/, heading: 'Plank', at: 1 },
        ],
        async (i) => {
          if (i === 0) await shoot(page, `${m.name}-open`);
          // Vaishali saves from her phone while the list is open (her live tab re-renders the page).
          if (i === 2) {
            vaiLog.tick('Plank', 1);
            await vaiLog.save();
            await page.waitForTimeout(1500);
          }
        },
      );

      // A swapped exercise: Pullups swapped for Hamstring Stretch, then away and back to it through the list.
      await jumpThrough([{ row: /^Pullups/, heading: 'Pullups', at: 5 }]);
      await press(page.getByRole('button', { name: /^Swap/ }).first());
      const swap = page.getByRole('dialog', { name: /^Swap Pullups/ });
      await swap.getByRole('searchbox').fill('hamstring');
      await press(swap.getByRole('button', { name: /Hamstring Stretch/ }).first());
      await expect(page.getByRole('heading', { level: 2, name: 'Hamstring Stretch' })).toBeVisible();
      await jumpThrough([
        { row: /^Barbell Squat/, heading: 'Barbell Squat', at: 6 },
        { row: /^Hamstring Stretch/, heading: 'Hamstring Stretch', at: 5 },
      ]);

      // Shared log: hand it back, Parv logs on his phone, the coach takes over again.
      await press(page.getByRole('button', { name: 'Hand back to Parv' }));
      await expect(page).toHaveURL(new RegExp(`/clients/${parv.id}/logs/${parvLog.id}`));
      await expect(page.getByRole('button', { name: 'Take over' })).toBeVisible();
      await press(page.getByRole('button', { name: 'Take over' }));
      await expect(page.getByRole('button', { name: 'Finish session' })).toBeVisible();
      await jumpThrough([
        { row: /^Overhead|^Dumbbell Bicep Curl/, heading: 'Dumbbell Bicep Curl', at: 7 },
        { row: /^Rope Jumping \+ Pushups/, heading: 'Superset · 3 rounds', at: 2 },
      ]);

      // From Vaishali's live view, Parv's tab (the coach's session inside the log page's Training now).
      await page.goto(`/clients/${vai.id}/logs/${vaiLog.id}`);
      await press(page.getByRole('tablist').getByRole('tab', { name: /^Parv/ }));
      await expect(page.getByRole('button', { name: 'Finish session' })).toBeVisible();
      await jumpThrough(
        [
          { row: /^Cable Crossover/, heading: 'Cable Crossover', at: 8 },
          { row: /^Bodyweight Squat/, heading: 'Bodyweight Squat', at: 3 },
        ],
        async (i) => {
          if (i === 0) {
            vaiLog.tick('Plank', 1);
            await vaiLog.save();
            await page.waitForTimeout(1500);
          }
        },
      );
      await shoot(page, `${m.name}-after`);
    });
  });
}
