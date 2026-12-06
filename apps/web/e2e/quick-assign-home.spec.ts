import { expect, test, type Page } from '@playwright/test';
import { serviceClient, signInAsCoach } from './helpers';
import { browserToday, deleteCoach, demoWorkspace, freshClient, newCoachWithClient, nextMonday, seedLibraryWorkout, seedProgram, signInAs, unique } from './assign-helpers';

// Home's Assign: a plain link to the client's Training calendar (no dialog opens by itself there). A Needs attention
// row whose plan runs out has it as its one button (1 click). Home search lands on Training too. (The redesigned Home
// has no Today rows with a "⋯" menu; Upcoming workouts rows keep only their one action.)
const admin = serviceClient();
const users: string[] = [];
const coaches: Awaited<ReturnType<typeof newCoachWithClient>>[] = [];
let workspaceId: string;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});

test.afterAll(async () => {
  for (const id of users) await admin.auth.admin.deleteUser(id);
  for (const c of coaches) await deleteCoach(admin, c);
});

test('client search on Home lands on Training', async ({ page }) => {
  const last = `Find${unique()}`;
  const clientId = await freshClient(admin, workspaceId, 'Fay', last);
  users.push(clientId);
  await signInAsCoach(page);
  await page.goto('/home');
  await page.getByRole('combobox', { name: 'Find a client' }).fill(last);
  await page.getByRole('option', { name: new RegExp(`Fay ${last}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/clients/${clientId}/training$`));
  await expect(page.getByRole('heading', { name: 'Training' })).toBeVisible();
});

test('with no programs, Assign program offers Build a program or a single workout instead of a dead end', async ({ page }) => {
  const coach = await newCoachWithClient(admin, 'NoProg');
  coaches.push(coach);
  await signInAs(page, coach.email);
  await page.getByRole('link', { name: `Assign to ${coach.clientName}` }).first().click();
  await expect(page).toHaveURL(new RegExp(`/clients/${coach.clientId}/training$`));
  await page.getByRole('button', { name: 'Assign program', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Assign a program' });
  await expect(dialog.getByRole('link', { name: 'Build a program' })).toHaveAttribute('href', '/programs/new');
  await dialog.getByRole('button', { name: 'Add a single workout' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Add a workout' })).toBeVisible();
});

// The Clients list's Assign (a row with nothing planned) asks first: Program or Workout. Each choice lands on the
// client's Training tab with that pop-up open, and finishing it puts the workouts on their calendar.
async function coachForClientsAssign(tag: string) {
  const coach = await newCoachWithClient(admin, tag);
  coaches.push(coach);
  const workoutId = await seedLibraryWorkout(admin, coach.workspaceId, `Lib Pick ${tag}`);
  await seedProgram(admin, coach.workspaceId, `Block ${tag}`, 1, [{ week: 1, day: 1, workoutId }]);
  return { coach, workoutId };
}

async function openClientsAssign(page: Page, clientName: string) {
  await page.goto('/clients');
  const row = page.getByRole('list', { name: 'Clients', exact: true }).getByRole('listitem').filter({ hasText: clientName });
  await expect(row).toContainText('Nothing planned');
  const button = row.getByRole('button', { name: `Assign to ${clientName}`, exact: true });
  await expect(button).toHaveText('Assign');
  await button.click();
  const menu = page.getByRole('menu', { name: `Assign to ${clientName}` });
  await expect(menu.getByRole('menuitem')).toHaveText([/^ProgramSeveral weeks of workouts at once$/, /^WorkoutOne workout on a day you pick$/]);
  return { button, menu };
}

test('Clients list: Assign → Workout adds one library workout to a day', async ({ page }) => {
  const { coach, workoutId } = await coachForClientsAssign('CLW');
  await signInAs(page, coach.email);
  const { button, menu } = await openClientsAssign(page, coach.clientName);

  // Keyboard: the first choice has focus, Escape closes and gives focus back to Assign.
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();
  // Enter opens it again; Down then Enter picks Workout.
  await page.keyboard.press('Enter');
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(new RegExp(`/clients/${coach.clientId}/training`));
  const dialog = page.getByRole('dialog', { name: 'Add a workout' });
  await expect(dialog).toBeVisible();
  // Only that pop-up: the menu closed before it opened.
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.getByRole('menu')).toHaveCount(0);
  const today = await browserToday(page);
  await dialog.getByRole('button', { name: 'Lib Pick CLW', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(async () => (await admin.from('workouts').select('id').eq('client_id', coach.clientId).eq('source_workout_id', workoutId).eq('scheduled_on', today)).data?.length)
    .toBe(1);
});

test('Clients list: Assign → Program assigns a program from next Monday', async ({ page }) => {
  const { coach, workoutId } = await coachForClientsAssign('CLP');
  await signInAs(page, coach.email);
  const { menu } = await openClientsAssign(page, coach.clientName);
  await menu.getByRole('menuitem', { name: /^Program/ }).click();

  await expect(page).toHaveURL(new RegExp(`/clients/${coach.clientId}/training`));
  const dialog = page.getByRole('dialog', { name: 'Assign a program' });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await dialog.getByRole('radio', { name: 'Block CLP', exact: true }).check();
  await dialog.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(dialog).toBeHidden();
  const monday = nextMonday(await browserToday(page));
  await expect
    .poll(async () => (await admin.from('workouts').select('scheduled_on').eq('client_id', coach.clientId).eq('source_workout_id', workoutId)).data?.map((w) => w.scheduled_on))
    .toEqual([monday]);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('Clients list: Assign is an action sheet with Program and Workout; Workout opens Add a workout', async ({ page }) => {
    const { coach } = await coachForClientsAssign('CLM');
    await signInAs(page, coach.email);
    const { menu } = await openClientsAssign(page, coach.clientName);
    // A sheet along the bottom, inside the screen.
    const box = (await menu.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await menu.getByRole('menuitem', { name: /^Workout/ }).click();
    await expect(page.getByRole('dialog', { name: 'Add a workout' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
  });
});
