// Barcode scanning rules. The camera and the picture stay on the phone: only these digits go to the food-search function.

/** Product barcodes only (EAN-13, EAN-8, UPC-A, UPC-E); no QR codes or other symbologies. */
export const BARCODE_TYPES = ['ean13', 'ean8', 'upc_a', 'upc_e'] as const;

/** Same pattern the food-search function accepts. */
export const BARCODE_PATTERN = /^[0-9]{8,14}$/;

/** The digits of a scanned code, or null when it can't be a product barcode (the function would refuse it). */
export function cleanBarcode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.trim();
  return BARCODE_PATTERN.test(digits) ? digits : null;
}

/** Where the scanner goes next after a scan. */
export type ScanResult<F> = { kind: 'found'; food: F } | { kind: 'not_found'; code: string } | { kind: 'invalid' };

/** Looks a scanned code up: invalid digits never leave the phone; a miss keeps the digits for Create a food. */
export async function resolveScan<F>(raw: unknown, lookup: (code: string) => Promise<F | null>): Promise<ScanResult<F>> {
  const code = cleanBarcode(raw);
  if (!code) return { kind: 'invalid' };
  const food = await lookup(code);
  return food ? { kind: 'found', food } : { kind: 'not_found', code };
}
