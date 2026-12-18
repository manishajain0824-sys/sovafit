import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const notFound = vi.hoisted(() => vi.fn(() => { throw new Error('NEXT_NOT_FOUND'); }));
const requireAdmin = vi.hoisted(() => vi.fn(() => Promise.resolve({})));

vi.mock('next/navigation', () => ({ notFound }));
vi.mock('@/lib/admin', () => ({ requireAdmin }));
vi.mock('@/lib/theme-server', () => ({ currentTheme: () => Promise.resolve('light') }));

import GalleryPage from './page';

describe('/gallery', () => {
  beforeEach(() => { notFound.mockClear(); requireAdmin.mockClear(); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('is a 404 in production, before any sign-in check', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_ENV', 'production');
    await expect(GalleryPage()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFound).toHaveBeenCalledOnce();
    expect(requireAdmin).not.toHaveBeenCalled();
  });

  it.each(['staging', 'development', ''])('renders for the owner outside production (%j)', async (env) => {
    vi.stubEnv('NEXT_PUBLIC_APP_ENV', env);
    await expect(GalleryPage()).resolves.toBeTruthy();
    expect(notFound).not.toHaveBeenCalled();
    expect(requireAdmin).toHaveBeenCalledWith('owner');
  });
});
