import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/app/(coach)/clients/[clientId]/flags-actions', () => ({ markFlagsSeen: vi.fn(), setFlagResolved: vi.fn() }));

import { FlagsCard } from './flags-card';

const render = (clientId: string | null) =>
  renderToStaticMarkup(<FlagsCard clientId={clientId} clientName="Asha Rao" flags={[]} readOnly={false} today="2026-12-23" />);

describe('FlagsCard seen line', () => {
  it('shows "sees these flags in the app" when the client is in the app', () => {
    expect(render('c1')).toContain('Asha sees these flags in the app, but never your notes.');
  });

  it('hides it when the person is not in the app (clientId null)', () => {
    expect(render(null)).not.toContain('sees these flags in the app');
  });
});
