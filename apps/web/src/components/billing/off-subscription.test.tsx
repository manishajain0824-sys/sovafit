import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

let path = '/home';
vi.mock('next/navigation', () => ({ usePathname: () => path }));
const { OffSubscription } = await import('./off-subscription');

it('the banner is on every page except Subscription, which says it itself', () => {
  const at = (p: string) => {
    path = p;
    return renderToStaticMarkup(<OffSubscription>banner</OffSubscription>);
  };
  expect(at('/home')).toBe('banner');
  expect(at('/clients/choose-active')).toBe('banner');
  expect(at('/subscription')).toBe('');
});
