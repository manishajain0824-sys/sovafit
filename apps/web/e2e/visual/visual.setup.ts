import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { test as setup } from '@playwright/test';
import { signInThroughForm } from '../helpers';
import { LOGGER_COACH, LOGGER_STATE, VISUAL_COACH, VISUAL_IDS, VISUAL_STATE, seedVisualWorkspace } from './visual-fixtures';

// Re-creates the made-up "Harbor Strength" workspaces and signs both coaches in once per visual run.
setup('seed the visual workspaces and sign their coaches in', async ({ browser }) => {
  setup.setTimeout(180_000);
  const ids = await seedVisualWorkspace();
  mkdirSync(dirname(VISUAL_IDS), { recursive: true });
  writeFileSync(VISUAL_IDS, JSON.stringify(ids, null, 2));
  for (const [email, file] of [[VISUAL_COACH.email, VISUAL_STATE], [LOGGER_COACH.email, LOGGER_STATE]] as const) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signInThroughForm(page, email, VISUAL_COACH.password);
    await context.storageState({ path: file });
    await context.close();
  }
});
