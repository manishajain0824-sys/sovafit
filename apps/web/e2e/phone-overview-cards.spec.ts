import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { addDays, browserToday, demoWorkspace, freshClient } from './assign-helpers';
import { seedLog, serviceClient, signInAsCoach } from './helpers';

// Smaller Overview cards on a phone (approved 1 Jan 2027). Only under 600 px; from there the page is as before.

const admin = serviceClient();
const created: string[] = [];
let workspaceId: string;

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
});

test.afterAll(async () => {
  if (created.length === 0) return;
  await admin.from('workout_logs').delete().in('client_id', created);
  await admin.from('workouts').delete().in('client_id', created);
  await admin.from('client_flags').delete().in('client_id', created);
  for (const id of created) await admin.auth.admin.deleteUser(id);
});

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { defaultBrowserType, ...iphone13 } = devices['iPhone 13'];
test.use({ ...iphone13, viewport: { width: 390, height: 844 } });

async function openOverview(page: Page, done = false): Promise<void> {
  const id = await freshClient(admin, workspaceId, 'Dana', `Cards${Date.now() % 100000}`);
  created.push(id);
  const flag = await admin.from('client_flags').insert({ workspace_id: workspaceId, client_id: id, region: 'lower_back', side: 'centre', type: 'pain', note: '', since: '2026-11-22' });
  if (flag.error) throw flag.error;
  await signInAsCoach(page);
  const workout = await admin.from('workouts').insert({ workspace_id: workspaceId, client_id: id, scheduled_on: await browserToday(page), name: 'Legs' }).select('id').single();
  if (workout.error) throw workout.error;
  // Readings, so Body metrics has its chart and Period picker.
  for (const [offset, kg] of [[-9, 65], [-1, 64.2]] as const) {
    const m = await admin.from('body_measurements').insert({ workspace_id: workspaceId, client_id: id, measured_on: addDays(await browserToday(page), offset), source: 'coach' }).select('id').single();
    if (m.error) throw m.error;
    const v = await admin.from('body_measurement_values').insert({ measurement_id: m.data.id, metric_key: 'weight_kg', value: kg });
    if (v.error) throw v.error;
  }
  if (done) {
    const at = new Date().toISOString();
    await seedLog(admin, { workspaceId, clientId: id, name: 'Legs', plannedWorkoutId: workout.data.id, startedAt: at, finishedAt: at });
  }
  await page.goto(`/clients/${id}`);
  await expect(page.getByRole('region', { name: 'Today', exact: true })).toHaveAttribute('data-today', 'planned');
  await expect(page.getByTestId('flags-card')).toBeVisible();
}

const style = (el: Locator, prop: string) => el.evaluate((node, p) => getComputedStyle(node).getPropertyValue(p), prop);

/** How far the element answers a tap, top to bottom and side to side (its ::after included). */
async function hitSize(el: Locator) {
  await el.scrollIntoViewIfNeeded();
  await el.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  return el.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    const hits = (x: number, y: number) => node.contains(document.elementFromPoint(x, y));
    const reach = (dx: number, dy: number) => {
      let n = 0;
      while (n < 60 && hits(cx + dx * (n + 1), cy + dy * (n + 1))) n++;
      return n;
    };
    return { width: reach(-1, 0) + reach(1, 0) + 1, height: reach(0, -1) + reach(0, 1) + 1 };
  });
}

test('phone: tighter cards, smaller head and buttons with 44 px to tap, and the two phone-only text cuts', async ({ page }) => {
  await openOverview(page);
  const tasks = page.getByTestId('tasks-card');
  const flags = page.getByTestId('flags-card');

  for (const card of [tasks, flags]) {
    expect(await style(card, 'padding')).toBe('11px 12px 12px 15px');
    expect(await style(card, 'border-top-left-radius')).toBe('18px');
  }
  const box = (await tasks.boundingBox())!;
  expect(box.x).toBe(12);
  expect(box.width).toBe(390 - 24);
  const flagsBox = (await flags.boundingBox())!;
  expect(Math.round(flagsBox.y - (box.y + box.height))).toBe(8);
  // Empty Tasks: one row.
  await expect(tasks.getByText(/^No tasks yet/)).toBeHidden();
  expect(box.height).toBeLessThan(70);

  expect(await style(tasks.locator('[data-card-icon]'), 'width')).toBe('30px');
  expect(await style(tasks.getByRole('heading'), 'font-size')).toBe('15.5px');

  const body = page.locator('[aria-labelledby="body-heading"]');
  for (const button of [
    tasks.getByRole('button', { name: '+ Task' }),
    flags.getByRole('button', { name: '+ Flag' }),
    flags.getByRole('button', { name: /^Resolve/ }),
    body.getByRole('link', { name: '+ Log metric' }),
  ]) {
    // The drawn pill (::before) is 34 high inside the 44 px button.
    expect(await button.evaluate((node) => parseFloat(getComputedStyle(node, '::before').height))).toBeLessThanOrEqual(36);
    expect((await hitSize(button)).height).toBeGreaterThanOrEqual(44);
  }

  // The top bar lines up with the cards.
  const bar = await page.getByRole('link', { name: 'Back to Clients' }).evaluate((header) => {
    let node: Element | null = header;
    while (node && getComputedStyle(node).borderTopWidth === '0px') node = node.parentElement;
    const r = node!.getBoundingClientRect();
    return { x: r.x, width: r.width };
  });
  expect(bar).toEqual({ x: box.x, width: box.width });

  // The Period picker: drawn about 36 px high, 44 px to tap, 16 px text (no zoom on iPhone).
  const period = body.getByRole('combobox');
  const picker = await period.evaluate((node) => {
    const s = getComputedStyle(node);
    return { tap: node.getBoundingClientRect().height, drawn: node.getBoundingClientRect().height - parseFloat(s.borderTopWidth) - parseFloat(s.borderBottomWidth), clip: s.backgroundClip, font: s.fontSize };
  });
  expect(picker.tap).toBeGreaterThanOrEqual(44);
  expect(picker.drawn).toBeLessThanOrEqual(36);
  expect(picker.clip).toBe('padding-box');
  expect(picker.font).toBe('16px');

  // The figures: about 150 px high, no repeated caption under them, and a smaller pin.
  const figure = (await flags.locator('[data-flag-maps] svg').first().boundingBox())!;
  expect(figure.height).toBeGreaterThan(140);
  expect(figure.height).toBeLessThan(160);
  await expect(page.getByTestId('flag-key')).toBeHidden();
  const ring = (await flags.locator('[data-pin-ring]').boundingBox())!;
  expect(ring.width).toBeGreaterThan(14);
  expect(ring.width).toBeLessThan(18);
  const number = (await flags.locator('[data-pin] text').boundingBox())!;
  expect(number.height).toBeGreaterThanOrEqual(11);

  // No text under 12 px (drawn size: SVG text is scaled with its figure).
  const small = await page.locator('main').evaluate((main) =>
    [...main.querySelectorAll('*')].flatMap((el) => {
      const text = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (!text || !el.getClientRects().length || el.closest('title')) return [];
      const svg = el.closest('svg');
      const scale = svg?.viewBox.baseVal.width ? svg.getBoundingClientRect().width / svg.viewBox.baseVal.width : 1;
      const size = parseFloat(getComputedStyle(el).fontSize) * scale;
      return size < 11.9 ? [`${el.textContent} ${size.toFixed(1)}`] : [];
    }),
  );
  expect(small).toEqual([]);
});

test('phone: a finished workout has View on the title row, a pill that is 44 px to tap', async ({ page }) => {
  await openOverview(page, true);
  const today = page.getByRole('region', { name: 'Today', exact: true });
  expect(await style(today.getByRole('heading'), 'font-size')).toBe('20px');
  expect(await style(today, 'border-top-left-radius')).toBe('18px');
  const title = (await today.getByRole('heading').boundingBox())!;
  const view = today.getByRole('link', { name: /^View/ });
  const pill = (await view.boundingBox())!;
  expect(Math.abs(pill.y + pill.height / 2 - (title.y + title.height / 2))).toBeLessThan(2);
  expect(pill.height).toBeGreaterThanOrEqual(44);
  expect(await view.evaluate((node) => parseFloat(getComputedStyle(node, '::before').height))).toBeLessThanOrEqual(36);
});

test('iPad: the cards are as before', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await openOverview(page);
  const tasks = page.getByTestId('tasks-card');
  expect(await style(tasks, 'padding')).toBe('16px 16px 16px 18px');
  expect(await style(tasks.locator('[data-card-icon]'), 'width')).toBe('38px');
  await expect(tasks.getByText(/^No tasks yet/)).toBeVisible();
  await expect(page.locator('[aria-labelledby="body-heading"]').getByRole('link', { name: '+ Log metric' })).toHaveCount(1);
});
