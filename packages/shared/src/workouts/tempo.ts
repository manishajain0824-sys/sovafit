/**
 * An exercise's tempo, "3-1-1-0": seconds down, pause, up, pause. Each part is 0–9, or X for explosive. Coaches may
 * type it dashed ("3-1-X-0") or compact ("31X0", "3010"). Always stored dashed (no spaces, a capital X, plain hyphens):
 * the database checks that pattern, and the client app (build 13 on) shows the stored string as it is.
 */
export const TEMPO_PLACEHOLDER = '0-0-0-0';
export const TEMPO_PATTERN = /^[0-9X]-[0-9X]-[0-9X]-[0-9X]$/;
const COMPACT_TEMPO = /^[0-9X]{4}$/;
export const TEMPO_MESSAGE = 'Tempo is four parts like 3-1-1-0, each 0–9 or X (explosive).';

export type TempoResult = { ok: true; tempo: string | null } | { ok: false; message: string };

/**
 * Blank is no tempo. Spaces, a lowercase x, en / em dashes (an iPad's smart punctuation) and the compact four-character
 * form are accepted; a valid tempo comes back in the stored dashed form.
 */
export function parseTempo(text: string | null | undefined): TempoResult {
  const t = (text ?? '').replace(/\s+/g, '').replace(/[–—−]/g, '-').toUpperCase();
  if (t === '') return { ok: true, tempo: null };
  if (COMPACT_TEMPO.test(t)) return { ok: true, tempo: t.split('').join('-') };
  return TEMPO_PATTERN.test(t) ? { ok: true, tempo: t } : { ok: false, message: TEMPO_MESSAGE };
}

/** A stored tempo as it is when valid, else null (a bad value is never shown to a client). */
export function validTempo(tempo: string | null | undefined): string | null {
  const r = parseTempo(tempo);
  return r.ok ? r.tempo : null;
}

/** The builder's tempo box when it is left: a valid tempo in its stored form, blank as null, a bad one as typed. */
export function tidyTempo(text: string | null | undefined): string | null {
  const r = parseTempo(text);
  if (r.ok) return r.tempo;
  return text ?? null;
}
