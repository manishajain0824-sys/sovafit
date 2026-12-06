import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ScanDialog } from './scan-dialog';
import type { ScanRow } from './load';
import { SCAN_PRINTOUT_UPLOAD } from './scan-printout';

vi.mock('./actions', () => ({ saveScan: vi.fn(), saveScanFields: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: vi.fn() }));
vi.mock('@/components/reload-button', () => ({ ReloadButton: () => null }));

const withPrintout: ScanRow = {
  id: '00000000-0000-4000-8000-000000000001',
  measuredOn: '2026-12-01',
  createdAt: '2026-12-01T10:00:00Z',
  source: 'coach',
  printoutUrl: 'https://example.test/printout.pdf',
  hasPrintout: true,
  values: { body_fat_pct: 22 },
};

const render = (scan: ScanRow | null) =>
  renderToStaticMarkup(
    <ScanDialog
      workspaceId="w"
      clientId="c"
      units="kg"
      customs={[]}
      enabledFields={['weight_kg', 'body_fat_pct']}
      scan={scan}
      today="2026-12-06"
      onSaved={() => {}}
      onWarning={() => {}}
      onClose={() => {}}
    />,
  );

describe('ScanDialog printout (head coach, 5 Dec 2026: "No print out for now")', () => {
  it('the upload is switched off', () => {
    expect(SCAN_PRINTOUT_UPLOAD).toBe(false);
  });

  it('a new scan has number fields only: no file input, no Printout label', () => {
    const html = render(null);
    expect(html).toContain('Body fat');
    expect(html).not.toContain('type="file"');
    expect(html).not.toMatch(/Printout/i);
  });

  it('editing a scan that has a printout offers no replace or remove', () => {
    const html = render(withPrintout);
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain('Remove the current printout');
  });
});
