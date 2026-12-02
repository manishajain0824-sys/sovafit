import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('./actions', () => ({ retestDefaultKeys: vi.fn() }));
vi.mock('../clients/[clientId]/assessments/start-dialog', () => ({ StartDialog: () => null }));

const { RunHero } = await import('./run-hero');

const hero = (picture?: boolean) => renderToStaticMarkup(<RunHero clients={[]} library={[]} templates={[]} picture={picture} />);

describe('RunHero', () => {
  it("Home's picture card: our own static silk picture, decorative, sized, decoded off the main thread", () => {
    const out = hero(true);
    const img = out.match(/<img [^>]*>/)?.[0] ?? '';
    expect(img).toContain('src="/art/silk-copper.webp"');
    expect(img).toContain('alt=""');
    expect(img).toContain('width="800"');
    expect(img).toContain('height="520"');
    expect(img).toContain('decoding="async"');
    // The picture comes before the words (it sits under them) and is hidden from screen readers.
    expect(out.indexOf('<img')).toBeLessThan(out.indexOf('Run an assessment'));
    expect(out).toMatch(/<span [^>]*aria-hidden="true"[^>]*><img/);
  });

  it('keeps the copper gradient card (no picture) everywhere else', () => {
    expect(hero()).not.toContain('<img');
  });
});
