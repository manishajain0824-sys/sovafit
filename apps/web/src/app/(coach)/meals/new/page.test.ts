import { describe, expect, it, vi } from 'vitest';

const redirect = vi.fn<(to: string) => void>();
vi.mock('next/navigation', () => ({ redirect: (to: string) => redirect(to) }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'w1' }) }));

describe('/meals/new', () => {
  it('sends old links to the recipe form: there is no quick recipe to start any more', async () => {
    const { default: NewMealPage } = await import('./page');
    await NewMealPage();
    expect(redirect).toHaveBeenCalledWith('/nutrition/recipes/new');
  });
});
