// Zero-width characters, bidi controls and Unicode Tag characters: invisible on screen, readable by a model. Removed
// from every question, tool result and model reply so hidden instructions can't ride along.
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu;

export function stripInvisible(text: string): string {
  return text.replace(INVISIBLE, '');
}
