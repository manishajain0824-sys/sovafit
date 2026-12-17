// Barcode scanning rules. The camera and the picture stay on the phone: only these digits go to the food-search function.
// The 8-14 digit rule (same as the function and the foods.barcode check) lives in packages/shared.
import { BARCODE_PATTERN, cleanBarcode } from '@caltracker/shared';

export { BARCODE_PATTERN, cleanBarcode };

/** Product barcodes only (EAN-13, EAN-8, UPC-A, UPC-E); no QR codes or other symbologies. */
export const BARCODE_TYPES = ['ean13', 'ean8', 'upc_a', 'upc_e'] as const;

/** Where the scanner goes next after a scan. */
export type ScanResult<F> = { kind: 'found'; food: F } | { kind: 'not_found'; code: string } | { kind: 'invalid' };

/** Looks a scanned code up: invalid digits never leave the phone; a miss keeps the digits for Create a food. */
export async function resolveScan<F>(raw: unknown, lookup: (code: string) => Promise<F | null>): Promise<ScanResult<F>> {
  const code = cleanBarcode(raw);
  if (!code) return { kind: 'invalid' };
  const food = await lookup(code);
  return food ? { kind: 'found', food } : { kind: 'not_found', code };
}
