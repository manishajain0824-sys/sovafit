import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SupersetBox, SupersetChip, type Link } from './superset-switch';

const link = (patch: Partial<Link> = {}): Link => ({ on: false, label: 'Superset Hip CARS with Hip shifts', blocked: null, onToggle: () => {}, ...patch });

describe('the Superset chip', () => {
  it('is a small "Superset" toggle between two separate exercises, named after both', () => {
    const html = renderToStaticMarkup(<SupersetChip link={link()} />);
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-label="Superset Hip CARS with Hip shifts"');
    expect(html).toContain('>Superset</span>');
    expect(html).toContain('data-ph-capture-attribute-label="workout_superset_switch"');
    expect(html).not.toContain('aria-disabled');
  });

  it('is pressed when the two are joined', () => {
    expect(renderToStaticMarkup(<SupersetChip link={link({ on: true })} />)).toContain('aria-pressed="true"');
  });

  it('stays focusable when it can’t change, with the reason as its description and tooltip', () => {
    const html = renderToStaticMarkup(<SupersetChip link={link({ blocked: 'Supersets hold up to 4 exercises' })} />);
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toMatch(/<button[^>]*disabled=""/);
    expect(html).toContain('title="Supersets hold up to 4 exercises"');
    const describedBy = /aria-describedby="([^"]+)"/.exec(html)![1]!;
    expect(html).toContain(`id="${describedBy}"`);
    expect(html).toContain('>Supersets hold up to 4 exercises</p>');
  });
});

describe('a superset’s box', () => {
  it('is one named group in the superset’s colour', () => {
    const html = renderToStaticMarkup(
      <SupersetBox tone="exercise2" label="Superset: Hip CARS and Hip shifts">
        <p>rows</p>
      </SupersetBox>,
    );
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Superset: Hip CARS and Hip shifts"');
    expect(html).toContain('--box-tone:var(--ct-exercise2)');
    expect(html).toContain('<p>rows</p>');
  });
});
