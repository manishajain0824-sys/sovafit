import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

const ME = '11111111-1111-4111-8111-111111111111';
const MARK = '33333333-3333-4333-8333-333333333333';
const get = vi.fn<(name: string) => { value: string } | undefined>();
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get }) }));
vi.mock('./sign-in-form', () => ({ SignInForm: () => null }));

import { AfterSignOut } from '@/components/sign-out/after-sign-out';
import SignInPage from './page';

function find(node: ReactNode): ReactElement<{ ended: unknown }> | null {
  if (Array.isArray(node)) return (node as ReactNode[]).map(find).find(Boolean) ?? null;
  if (!isValidElement<{ children?: ReactNode; ended: unknown }>(node)) return null;
  return node.type === AfterSignOut ? node : find(node.props.children);
}
const ended = async (error?: string) => find(await SignInPage({ searchParams: Promise.resolve(error ? { error } : {}) }))!.props.ended;

it('clears for the coach whose session the server ended, and for nobody on a plain visit or an old link', async () => {
  get.mockReturnValue({ value: `${ME}.ended.${MARK}` });
  for (const e of ['signed-out', 'method-removed', 'two-step-again', 'passkeys-off']) expect(await ended(e)).toEqual({ userId: ME, chosen: false, mark: MARK });
  get.mockReturnValue({ value: `${ME}.chosen.${MARK}` });
  expect(await ended('signed-out')).toEqual({ userId: ME, chosen: true, mark: MARK });
  expect(await ended('link')).toBeNull();
  // The plain page is a stored snapshot (lib/static-pages.ts): it must not look at cookies.
  get.mockClear();
  expect(await ended()).toBeNull();
  expect(get).not.toHaveBeenCalled();
  get.mockReturnValue(undefined);
  expect(await ended('signed-out')).toBeNull();
});
