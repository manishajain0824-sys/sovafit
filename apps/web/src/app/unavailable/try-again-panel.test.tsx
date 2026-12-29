import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TryAgainPanel } from './try-again-panel';

describe('TryAgainPanel', () => {
  it('says the page could not be loaded and offers to try again', () => {
    const html = renderToStaticMarkup(<TryAgainPanel />);
    expect(html).toContain('We couldn&#x27;t load this. Try again.');
    expect(html).toMatch(/<button[^>]*>.*Try again/);
  });
});
