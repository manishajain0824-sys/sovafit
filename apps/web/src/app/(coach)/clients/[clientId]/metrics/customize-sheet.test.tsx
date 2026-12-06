import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The server actions are never called by a static render.
vi.mock('./actions', () => ({}));

const { NEW_METRIC_START, NewMetricForm } = await import('./customize-sheet');

const form = () =>
  renderToStaticMarkup(
    <NewMetricForm id="f" units="lb" clientFirstName="Maya" submit={vi.fn()} onAdded={vi.fn()} onDirty={vi.fn()} onBusy={vi.fn()} onNamed={vi.fn()} />,
  );

describe('New metric form (Customize metrics)', () => {
  it('always starts on "This client only" (spec: the safer default), never on All clients', () => {
    expect(NEW_METRIC_START.scope).toBe('client');
    const out = form();
    expect(out).toMatch(/aria-pressed="true"[^>]*>This client only</);
    expect(out).toMatch(/aria-pressed="false"[^>]*>All clients</);
    expect(out).toContain('Only on Maya’s Metrics.');
  });

  it('is measured as Length to start, like the app and the mockup', () => {
    expect(NEW_METRIC_START.kind).toBe('length');
    expect(form()).toMatch(/<option value="length" selected="">Length<\/option>/);
  });

  it('keeps its buttons out of the form body: Cancel / Add metric are pinned in the footer', () => {
    const out = form();
    expect(out).toContain('id="f"');
    expect(out).not.toContain('Add metric');
  });
});
