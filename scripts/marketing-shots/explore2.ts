import { readFileSync } from 'node:fs';
import pw from '../../apps/web/node_modules/@playwright/test';
import { fillSignIn } from '../../apps/web/e2e/helpers';
import { runInitial } from './flow';
import { NORA, PASSWORD } from './seed';
const { chromium } = pw;

for (const line of readFileSync(`${import.meta.dirname}/../../apps/web/.env.local`, 'utf8').split('\n')) {
  const m = /^(TRUSTED_DEVICE_SECRET)=(.+)$/.exec(line.trim());
  if (m) process.env[m[1]!] ??= m[2]!;
}
const ids = JSON.parse(readFileSync(`${import.meta.dirname}/.out/ids.json`, 'utf8'));
const out = process.argv[2]!;
const browser = await chromium.launch();
const ctx = await browser.newContext({ baseURL: 'http://localhost:3360', viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
const page = await ctx.newPage();
await fillSignIn(page, NORA.email, PASSWORD);
const snap = async (n: string) => {
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/a-${n}.png`, fullPage: true });
};
await runInitial(page, ids.nora.danaId, async (n) => {
  if (n === 'limitations-step') {
    await page.getByRole('button', { name: '+ Flag' }).click();
    await snap('flagdialog');
    console.log(await page.getByRole('dialog', { name: 'New flag' }).innerText());
    console.log(await page.getByRole('combobox', { name: 'Body part' }).innerText());
    await page.keyboard.press('Escape');
  }
});
await page.getByRole('button', { name: /Confirm all/ }).click();
await snap('confirmed');
await page.getByTestId('pick-exercises').click();
await page.getByTestId('assessment-exercises').waitFor();
await snap('exercises');
console.log(await page.locator('main').innerText());
await browser.close();
