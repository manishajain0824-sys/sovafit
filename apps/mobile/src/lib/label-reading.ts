// The label reader's output (modules/label-reader, JSON) as passes for the label rules (parseLabel in packages/shared).
// The reader is native code: whatever arrives is checked here, and anything not shaped like a reading is left out.
import type { LabelPass, LabelPoint, LabelQuad, LabelTextLine, LabelWord } from '@caltracker/shared';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function point(v: unknown): LabelPoint | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [x, y] = v as unknown[];
  return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

function quad(v: unknown): LabelQuad | null {
  if (!Array.isArray(v) || v.length !== 4) return null;
  const [a, b, c, d] = v.map(point);
  return a && b && c && d ? [a, b, c, d] : null;
}

function word(v: unknown): LabelWord | null {
  if (!isRecord(v) || typeof v.t !== 'string') return null;
  const q = quad(v.q);
  return q ? { t: v.t, q } : null;
}

function line(v: unknown): LabelTextLine | null {
  if (!isRecord(v) || typeof v.t !== 'string') return null;
  const q = quad(v.q);
  if (!q) return null;
  const w = Array.isArray(v.w) ? v.w.map(word).filter((x): x is LabelWord => x !== null) : [];
  return typeof v.c === 'number' && Number.isFinite(v.c) ? { t: v.t, c: v.c, q, w } : { t: v.t, q, w };
}

/** The reader's JSON as passes. Never throws: text that is not a reading gives no passes. */
export function labelPassesFromJson(raw: string): LabelPass[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.passes)) return [];
  const passes: LabelPass[] = [];
  for (const p of parsed.passes as unknown[]) {
    if (!isRecord(p) || !Array.isArray(p.lines)) continue;
    passes.push({ lines: p.lines.map(line).filter((x): x is LabelTextLine => x !== null) });
  }
  return passes;
}
