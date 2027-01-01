import { stripInvisible } from '@caltracker/shared';
import { withoutAddresses } from './routes';

// Sova's replies are plain text (plan 3.7, guardrail G7). Nothing in a reply is ever parsed as HTML, markdown, an
// image or a link: the pieces below are rendered as React text, so `<img>`, `![..](..)` and `[..](javascript:..)`
// stay visible characters. Links in the drawer come only from lib/sova/routes.ts, never from model text.

export type SovaPiece = { kind: 'text'; text: string } | { kind: 'quote'; text: string };

/** Paragraphs of a reply; consecutive "> " lines are a quoted draft (drawn as a message box, still plain text). */
export function sovaPieces(raw: string): SovaPiece[] {
  const pieces: SovaPiece[] = [];
  for (const para of withoutAddresses(stripInvisible(raw)).split(/\n\s*\n/)) {
    const lines = para.split('\n').map((l) => l.trimEnd());
    let buf: string[] = [];
    let quoting = false;
    const flush = () => {
      const text = buf.join('\n').trim();
      if (text) pieces.push({ kind: quoting ? 'quote' : 'text', text });
      buf = [];
    };
    for (const line of lines) {
      const isQuote = /^\s*>/.test(line);
      if (isQuote !== quoting) {
        flush();
        quoting = isQuote;
      }
      buf.push(isQuote ? line.replace(/^\s*>\s?/, '') : line);
    }
    flush();
  }
  return pieces;
}
