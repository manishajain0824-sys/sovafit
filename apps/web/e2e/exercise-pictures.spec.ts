import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { EXERCISE_OVERRIDE_PHOTO_BUCKET } from '@caltracker/shared';
import { demoWorkspace } from './assign-helpers';
import { serviceClient, signInAsCoach } from './helpers';
import { THEME_COOKIE } from '../src/lib/theme';

// Board EX1 (PO approved 2026-11-24): a coach replaces a built-in exercise's pictures with their own for their
// workspace, sees them in the library list too, and goes back to the default pictures after a confirm (files deleted).
// At phone (touch), iPad (touch) and desktop sizes. EXPICS_SHOTS=<dir> also saves screenshots, dark and light.

const admin = serviceClient();
const PHOTO = join(__dirname, 'fixtures', 'meal.jpg');
let workspaceId: string;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});

async function shot(page: Page, name: string) {
  const dir = process.env.EXPICS_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(500); // let a pop-up finish opening
  await page.screenshot({ path: join(dir, `${name}.png`) });
}

// The coach site's appearance is a cookie (Dark by default). Light runs only when saving screenshots.
const THEMES = process.env.EXPICS_SHOTS ? (['dark', 'light'] as const) : (['dark'] as const);

async function exerciseId(name: string): Promise<string> {
  const { data, error } = await admin.from('exercises').select('id').eq('name', name).eq('source', 'builtin').single();
  if (error) throw error;
  return data.id;
}

async function files(id: string): Promise<string[]> {
  const { data } = await admin.storage.from(EXERCISE_OVERRIDE_PHOTO_BUCKET).list(`${workspaceId}/${id}`, { limit: 100 });
  return (data ?? []).map((f) => f.name);
}

async function reset(id: string) {
  await admin.from('exercise_overrides').delete().eq('workspace_id', workspaceId).eq('exercise_id', id);
  const names = await files(id);
  if (names.length > 0) await admin.storage.from(EXERCISE_OVERRIDE_PHOTO_BUCKET).remove(names.map((n) => `${workspaceId}/${id}/${n}`));
}

// One built-in per size (each with our illustrations), untouched by other specs, so the sizes can run in parallel.
const SIZES = [
  { size: 'phone', exercise: 'Crunch Clap', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  { size: 'ipad', exercise: 'Medicine Ball Russian Twist', use: { viewport: { width: 820, height: 1180 }, isMobile: false, hasTouch: true } },
  { size: 'desktop', exercise: 'Kettlebell Sumo Squat', use: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false } },
] as const;

for (const { size, exercise, use } of SIZES) {
  test.describe(`exercise pictures at ${size}`, () => {
    test.use(use);
    // Same exercise in both themes: one after the other.
    test.describe.configure({ mode: 'serial' });

    for (const theme of THEMES) test(`replace a built-in exercise’s pictures, see them in the library, then use the defaults again (${theme})`, async ({ page }) => {
      const shots = (p: Page, name: string) => shot(p, `${name}-${theme}`);
      test.slow();
      const id = await exerciseId(exercise);
      await reset(id);
      try {
        await signInAsCoach(page);
        await page.context().addCookies([{ name: THEME_COOKIE, value: theme, url: page.url() }]);
        await page.goto(`/exercises/${id}`);
        const card = page.locator('section[aria-labelledby="pictures-heading"]');
        await expect(card.getByRole('heading', { name: 'Pictures' })).toBeVisible();
        await expect(card.getByTestId('pictures-tag')).toHaveText('CalTracker');
        await card.scrollIntoViewIfNeeded();
        await shots(page, `${size}-1-default`);

        // Replace: a pop-up (a sheet on the phone). Save waits for a picture.
        await card.getByRole('button', { name: 'Replace pictures' }).click();
        const dialog = page.getByRole('dialog', { name: 'Replace pictures' });
        await expect(dialog.getByText('Photos only. One is enough.')).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Save pictures' })).toBeDisabled();
        const chooser = page.waitForEvent('filechooser');
        await dialog.getByTestId('add-start-photo').click();
        await (await chooser).setFiles(PHOTO);
        await expect(dialog.getByRole('button', { name: 'Remove start photo' })).toBeVisible();
        await expect(dialog.getByText('Tap to change')).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Save pictures' })).toBeEnabled();
        await shots(page, `${size}-2-replace`);
        await dialog.getByRole('button', { name: 'Save pictures' }).click();
        await expect(dialog).toBeHidden();

        // Theirs: "Yours", who sees them, Replace and Use default pictures. One picture + its thumbnail stored.
        await expect(card.getByTestId('pictures-tag')).toHaveText('Yours');
        await expect(card.getByText(/^Clients in .+ see these\.$/)).toBeVisible();
        await expect(card.getByRole('img', { name: `${exercise}, start position` })).toHaveAttribute('src', new RegExp(EXERCISE_OVERRIDE_PHOTO_BUCKET));
        const { data: row } = await admin.from('exercise_overrides').select('start_photo_path, start_thumb_path, end_photo_path').eq('workspace_id', workspaceId).eq('exercise_id', id).single();
        expect(row?.start_photo_path).toMatch(new RegExp(`^${workspaceId}/${id}/[0-9a-f-]{36}\\.(webp|jpg)$`));
        expect(row?.end_photo_path).toBeNull();
        expect((await files(id)).sort()).toHaveLength(2);
        await card.scrollIntoViewIfNeeded();
        await shots(page, `${size}-3-yours`);

        // The library list shows their thumbnail too (signed link from the private bucket).
        await page.goto('/exercises');
        await page.getByLabel('Search exercises').first().fill(exercise);
        await expect(page.locator(`img[src*="${EXERCISE_OVERRIDE_PHOTO_BUCKET}"]`).first()).toBeVisible();
        await shots(page, `${size}-4-library`);

        // Use default pictures asks first, then deletes the files.
        await page.goto(`/exercises/${id}`);
        await card.getByRole('button', { name: 'Use default pictures' }).click();
        const confirm = page.getByRole('alertdialog', { name: 'Use default pictures?' });
        await expect(confirm.getByText('Your photos are deleted.', { exact: false })).toBeVisible();
        await shots(page, `${size}-5-confirm`);
        await confirm.getByRole('button', { name: 'Use default pictures' }).click();
        await expect(confirm).toBeHidden();
        await expect(card.getByTestId('pictures-tag')).toHaveText('CalTracker');
        await expect.poll(() => files(id)).toEqual([]);
        const { data: gone } = await admin.from('exercise_overrides').select('exercise_id').eq('workspace_id', workspaceId).eq('exercise_id', id);
        expect(gone).toEqual([]);
      } finally {
        await reset(id);
      }
    });
  });
}
