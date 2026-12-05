// The scan form's fields and parsing live in packages/shared (body/scan-form.ts), so the client app's InBody scan
// form stays the same as this one. Only the printout limits are the website's own.
export { customKey, inputsFor, parseScanForm, scanFields } from '@caltracker/shared';
export type { ScanCustomMetric as CustomMetric, ScanField, ScanParse } from '@caltracker/shared';

export const PRINTOUT_ERROR = 'Printouts must be an image or a PDF under 5 MB.';
export const MAX_PRINTOUT_BYTES = 5 * 1024 * 1024;
