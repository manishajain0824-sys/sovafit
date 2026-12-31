// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await -- test doubles: act() callbacks are async by contract */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MealForm, type MealFormValue } from './meal-form';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const refresh = vi.fn();
vi.mock('./meals.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh }), usePathname: () => '/meals/m1/edit' }));
const saveCoachMeal = vi.fn<(input: unknown) => Promise<{ ok: true }>>();
vi.mock('./actions', () => ({ saveCoachMeal: (input: unknown) => saveCoachMeal(input) }));

const meal: MealFormValue = {
  id: 'm1',
  name: 'Oats',
  macros: { calories: 400, protein: 20, carbs: 50, fat: 10 },
  ingredients: 'Oats',
  howTo: '',
  photo: null,
};

let root: Root;
let host: HTMLDivElement;

/** The page as the server draws it for this saved version. */
const draw = (version: string, initial: MealFormValue) =>
  act(async () => {
    root.render(<MealForm workspaceId="w1" initial={initial} isNew={false} version={version} logged={0} query="" />);
  });

/** The input or textarea under this label. */
function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  const found = [...host.querySelectorAll('label')].find((l) => l.querySelector('span')?.textContent === label);
  return found!.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!;
}
async function type(label: string, value: string) {
  const el = field(label);
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el) as object, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const save = () =>
  act(async () => {
    [...host.querySelectorAll('button')].find((b) => b.textContent === 'Save')!.click();
  });
const shows = (text: string) => host.textContent.includes(text);

beforeEach(() => {
  vi.clearAllMocks();
  // The phone action bar measures itself; jsdom has no ResizeObserver.
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  saveCoachMeal.mockResolvedValue({ ok: true });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe('quick recipe form, typing around a save', () => {
  const saved: MealFormValue = { ...meal, name: 'Oats bowl', macros: { ...meal.macros, calories: 500 } };

  it('keeps what was typed after the save when the refresh brings the saved meal back', async () => {
    await draw('v1', meal);
    await type('Name', ' Oats bowl ');
    await type('Calories (kcal)', '500.0');
    await save();
    expect(refresh).toHaveBeenCalledTimes(1);

    const typingIn = field('Ingredients');
    typingIn.focus();
    await type('Ingredients', 'Oats and milk');
    await draw('v2', saved);

    expect(field('Ingredients').value).toBe('Oats and milk');
    // The same box, still in focus: the next keystroke lands in it.
    expect(document.activeElement).toBe(typingIn);
    expect(shows('Unsaved changes')).toBe(true);
    // What the coach left alone shows as it was saved.
    expect(field('Name').value).toBe('Oats bowl');
    expect(field('Calories (kcal)').value).toBe('500');
  });

  it('keeps a field edited again after it was saved', async () => {
    await draw('v1', meal);
    await type('Calories (kcal)', '500');
    await save();

    await type('Calories (kcal)', '520');
    await draw('v2', { ...meal, macros: { ...meal.macros, calories: 500 } });

    expect(field('Calories (kcal)').value).toBe('520');
    expect(shows('Unsaved changes')).toBe(true);
  });

  it('keeps what was typed while the save was still on its way, however early the refresh lands', async () => {
    let finish!: (out: { ok: true }) => void;
    saveCoachMeal.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await draw('v1', meal);
    await type('Calories (kcal)', '500');
    await save();

    await type('Ingredients', 'Oats and milk');
    // The action's revalidation can redraw the page before the save's answer is handled.
    await draw('v2', { ...meal, macros: { ...meal.macros, calories: 500 } });
    expect(field('Ingredients').value).toBe('Oats and milk');
    await act(async () => finish({ ok: true }));

    expect(field('Ingredients').value).toBe('Oats and milk');
    expect(field('Calories (kcal)').value).toBe('500');
    expect(shows('Unsaved changes')).toBe(true);
  });

  const photo = (name: string) => ({ path: `w1/${name}.webp`, thumbPath: `w1/${name}-thumb.webp`, width: 800, height: 600, url: `https://photos.test/${name}` });
  const photoShown = () => host.querySelector('img[alt="Meal photo"]')?.getAttribute('src') ?? null;

  it('keeps a photo removed after the save off the form', async () => {
    await draw('v1', { ...meal, photo: photo('old') });
    await type('Calories (kcal)', '500');
    await save();

    await act(async () => {
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Remove photo')!.click();
    });
    await draw('v2', { ...saved, photo: photo('old') });

    expect(photoShown()).toBeNull();
    expect(shows('Unsaved changes')).toBe(true);
  });

  it('shows the saved photo when the photo was left alone', async () => {
    await draw('v1', { ...meal, photo: photo('old') });
    await type('Calories (kcal)', '500');
    await save();
    await draw('v2', { ...saved, name: 'Oats', photo: photo('new') });

    expect(photoShown()).toBe('https://photos.test/new');
    expect(shows('All changes saved')).toBe(true);
  });

  it('shows the saved meal, with nothing left to save, when nothing more was typed', async () => {
    await draw('v1', meal);
    await type('Name', ' Oats bowl ');
    await type('Calories (kcal)', '500');
    await save();
    await draw('v2', saved);

    expect(field('Name').value).toBe('Oats bowl');
    expect(shows('All changes saved')).toBe(true);
  });
});

describe('quick recipe form, who sees it', () => {
  const hint = 'Shared with all your clients.';

  it('says a new one is shared with all clients', async () => {
    await act(async () => {
      root.render(<MealForm workspaceId="w1" initial={{ ...meal, name: '' }} isNew version="v1" logged={0} query="" />);
    });
    expect(shows(hint)).toBe(true);
  });

  it('does not say so on a saved meal, whose sharing the coach may have changed', async () => {
    await draw('v1', meal);
    expect(shows(hint)).toBe(false);
  });
});
