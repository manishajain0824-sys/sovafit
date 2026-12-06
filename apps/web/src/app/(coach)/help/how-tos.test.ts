import { describe, expect, it } from 'vitest';
import { SCAN_PRINTOUT_UPLOAD } from '../clients/[clientId]/progress/scan-printout';
import { HOW_TOS } from './how-tos';

describe('Help how-tos', () => {
  it('"Add a body scan" mentions attaching the printout only while the upload is on', () => {
    const scan = HOW_TOS.find((h) => h.title === 'Add a body scan');
    expect(scan?.steps[1]).toBe('Tap Add scan and type in the numbers from the InBody printout.');
    expect(SCAN_PRINTOUT_UPLOAD).toBe(false);
    expect(HOW_TOS.flatMap((h) => h.steps).join(' ')).not.toMatch(/attach the printout/i);
  });
});
