import type { LabelResult } from '../../../src/nutrition/label';

/** Output of parse2.py for one label (JSON numbers may be ints or floats there). */
export interface PyResult {
  basis: number | null;
  basis_check: boolean;
  vals: Record<string, number>;
  check: string[];
  flags: string[];
  id?: string;
}

/** Differences between the Python and TypeScript results; empty = identical. */
export function differences(py: PyResult, ts: LabelResult): string[] {
  const out: string[] = [];
  if (py.basis !== ts.basis) out.push(`basis ${py.basis} vs ${ts.basis}`);
  if (py.basis_check !== ts.basisCheck) out.push(`basis_check ${py.basis_check} vs ${ts.basisCheck}`);
  const tv: Record<string, number | undefined> = ts.vals;
  const keys = [...new Set([...Object.keys(py.vals), ...Object.keys(tv)])].sort();
  for (const k of keys) if (py.vals[k] !== tv[k]) out.push(`${k} ${py.vals[k]} vs ${tv[k]}`);
  if (py.check.join(',') !== ts.check.join(',')) out.push(`check [${py.check.join()}] vs [${ts.check.join()}]`);
  if (py.flags.join(',') !== ts.flags.join(',')) out.push(`flags [${py.flags.join()}] vs [${ts.flags.join()}]`);
  return out;
}

/** Python's JSON output in a stable one-line form, for the report. */
export const show = (r: PyResult): string =>
  JSON.stringify({ basis: r.basis, basis_check: r.basis_check, vals: r.vals, check: r.check, flags: r.flags });
