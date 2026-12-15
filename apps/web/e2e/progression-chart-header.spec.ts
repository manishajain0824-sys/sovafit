import { expect, test, type Locator } from '@playwright/test';
import { addDays } from '@caltracker/shared';
import { demoWorkspace, freshClient, unique } from './assign-helpers';
import { seedLog, serviceClient, signInAsCoach } from './helpers';

// Coach, program progression (owner, iPad, 2026-12-12): the readout chip ("W1 30 lb 8 reps") sat on the card title
// "Weight & Reps Progression", and the title sat lower than the Exercise select. The title and the select share one
// header row, and the chip has its own row between that header and the plot, at every width.

const admin = serviceClient();
const WIDTHS = [390, 820, 1024, 1440];
let workspaceId: string;
let clientId: string;
const program = `Header Check ${unique()}`;
const longName = `Single Arm Landmine Rotational Press With Offset Stance ${unique()}`;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
  clientId = await freshClient(admin, workspaceId, 'Hdr', 'Check');
  const today = new Date().toISOString().slice(0, 10);
  const start = addDays(today, -15);
  const a = await admin.from('program_assignments').insert({ workspace_id: workspaceId, client_id: clientId, program_name: program, weeks: 8, start_date: start });
  if (a.error) throw a.error;
  const ex = await admin.from('exercises').insert({ workspace_id: workspaceId, source: 'custom', name: longName, tracking_type: 'weight_reps', equipment: 'barbell' });
  if (ex.error) throw ex.error;
  // Three weeks of squats at rising weights, and the long-named lift in each too.
  for (const [i, kg] of [60, 65, 72.5].entries()) {
    const at = `${addDays(start, i * 7 + 1)}T12:00:00Z`;
    await seedLog(admin, { workspaceId, clientId, name: `Squat day ${i}`, startedAt: at, finishedAt: at, weightKg: kg, reps: 8 + i });
    await seedLog(admin, { workspaceId, clientId, name: `Press day ${i}`, startedAt: at, finishedAt: at, blocks: [{ exercises: [longName] }] });
  }
});

test.afterAll(async () => {
  await admin.from('program_assignments').delete().eq('program_name', program);
  await admin.from('exercises').delete().eq('name', longName);
  await admin.auth.admin.deleteUser(clientId);
});

const intersects = async (a: Locator, b: Locator) => {
  const [p, q] = [await a.boundingBox(), await b.boundingBox()];
  if (!p || !q) throw new Error('missing box');
  return p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
};

for (const width of WIDTHS) {
  test(`the readout chip stays clear of the title and the select at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await signInAsCoach(page);
    await page.goto(`/clients/${clientId}/progression`);
    const title = page.getByRole('heading', { name: 'Weight & Reps Progression' });
    const select = page.getByLabel('Exercise');
    const tip = page.getByTestId('progression-tip');
    const svg = page.getByRole('group', { name: /weight and reps by week/ });
    await expect(tip).toBeVisible();

    for (const exercise of [null, longName]) {
      if (exercise) await select.selectOption({ label: exercise });
      // The latest week, then an earlier week picked by pointer (the chip follows).
      for (const pick of ['latest', 'first'] as const) {
        if (pick === 'first') {
          const box = (await svg.boundingBox())!;
          await page.mouse.move(box.x + 50, box.y + box.height / 2);
        }
        // The title and the select sit on one aligned row whenever the card is wide enough for both side by side.
        if (width >= 820) {
          const [t, s] = [(await title.boundingBox())!, (await select.boundingBox())!];
          expect(Math.abs(t.y + t.height / 2 - (s.y + s.height / 2)), `title and select on one row (${exercise ?? 'default'})`).toBeLessThan(40);
        }
        expect(await intersects(title, tip), `title vs chip (${exercise ?? 'default'}, ${pick})`).toBe(false);
        expect(await intersects(select, tip), `select vs chip (${exercise ?? 'default'}, ${pick})`).toBe(false);
        expect(await intersects(svg, tip), `plot vs chip (${exercise ?? 'default'}, ${pick})`).toBe(false);
        const [t, s, c] = [(await title.boundingBox())!, (await select.boundingBox())!, (await tip.boundingBox())!];
        expect(c.y).toBeGreaterThanOrEqual(Math.max(t.y + t.height, s.y + s.height));
        expect(c.x).toBeGreaterThanOrEqual(0);
        expect(c.x + c.width).toBeLessThanOrEqual(width);
      }
    }
  });
}
