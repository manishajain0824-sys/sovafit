import { expect, test } from '@playwright/test';
import { serviceClient, signInAsCoach } from './helpers';
import { deleteCoach, demoWorkspace, freshClient, newCoachWithClient, signInAs, unique } from './assign-helpers';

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
