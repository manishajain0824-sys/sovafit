import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('./actions', () => ({ retestDefaultKeys: vi.fn() }));
vi.mock('../clients/[clientId]/assessments/start-dialog', () => ({ StartDialog: () => null }));

const { RunHero } = await import('./run-hero');

const hero = (picture = false) => renderToStaticMarkup(<RunHero clients={[]} library={[]} templates={[]} picture={picture} />);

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

  it("the redesigned Home's copper card: no picture or drawing, a one-line caption, Start pressable, the hint for screen readers only", () => {
    const out = renderToStaticMarkup(<RunHero clients={[]} library={[]} templates={[]} copper />);
    expect(out).not.toMatch(/<img|<svg[^>]*data-testid="anatomy-art"/);
    expect(out).toContain('Movement · Imbalances · Exercise recommendations');
    // Start is the filled copper button, never dimmed: with no name it puts the cursor in the box.
    const start = out.match(/<button[^>]*data-testid="run-hero-start"[^>]*>/)?.[0] ?? '';
    expect(start).not.toContain('aria-disabled');
    // The hint is still the box's description, kept off the screen.
    const hintId = out.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(hintId).toBeTruthy();
    expect(out).toMatch(new RegExp(`<p id="${hintId}" class="_heroHintSr_[^"]*"[^>]*>Pick a client, or type a name for someone not in the app yet\\.</p>`));
  });

  it('elsewhere Start stays dimmed until a name is picked or typed, and the hint shows', () => {
    const out = hero();
    expect(out.match(/<button[^>]*data-testid="run-hero-start"[^>]*>/)?.[0]).toContain('aria-disabled="true"');
    expect(out).toMatch(/class="_heroHint_[^"]*"/);
  });
});
