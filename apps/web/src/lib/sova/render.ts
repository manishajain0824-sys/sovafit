import { stripInvisible } from '@caltracker/shared';
import { withoutAddresses } from './routes';

// Sova's replies (plan 3.7, guardrail G7; MJ's reply layout, feedback/2026-12-31-sova/reply-v2). Only headings, bullets,
// numbered steps and bold are drawn. Everything else (links, images, HTML, tables, code, bare addresses) stays visible
// characters: the pieces below are rendered as React text, never as HTML. Links in the drawer come only from
// lib/sova/routes.ts, and rows and number tiles only from tool results, never from model text.

export type SovaSpan = { text: string; bold: boolean };
export type SovaPiece =
  | { kind: 'text'; spans: SovaSpan[] }
  | { kind: 'heading'; text: string }
  | { kind: 'bullets'; items: SovaSpan[][] }
  | { kind: 'steps'; start: number; items: SovaSpan[][] }
  /** A quoted draft or a client's words: drawn as a message box with no formatting at all. */
  | { kind: 'quote'; text: string };

const HEADING = /^\s{0,3}#{1,4}[ \t]+(.*\S)/;
const BOLD_LINE = /^\*\*([^*]+)\*\*:?$/;
const BULLET = /^\s*[-*•][ \t]+(.*\S)/;
const STEP = /^\s*(\d{1,2})[.)][ \t]+(.*\S)/;
const BOLD = /\*\*(?=\S)([^\n]*?[^\s])\*\*/g;

/** Bold runs of a line; text between backticks is left exactly as written. */
function spans(line: string): SovaSpan[] {
  const out: SovaSpan[] = [];
  const add = (text: string, bold: boolean) => {
    const last = out[out.length - 1];
    if (!text) return;
    if (last && last.bold === bold) last.text += text;
    else out.push({ text, bold });
  };
  line.split(/(`[^`\n]*`)/).forEach((part, i) => {
    if (i % 2) return add(part, false);
    part.split(BOLD).forEach((bit, j) => add(bit, j % 2 === 1));
  });
  return out;
}

export function sovaPieces(raw: string): SovaPiece[] {
  const pieces: SovaPiece[] = [];
  let text: string[] = [];
  let quote: string[] = [];
  let fenced = false;
  let literal = false; // the paragraph holds a code block: nothing in it is formatted
  const flush = () => {
    const joined = text.join('\n').trim();
    if (joined) pieces.push({ kind: 'text', spans: literal ? [{ text: joined, bold: false }] : spans(joined) });
    const quoted = quote.join('\n').trim();
    if (quoted) pieces.push({ kind: 'quote', text: quoted });
    text = [];
    quote = [];
    literal = false;
  };
  const item = (kind: 'bullets' | 'steps', content: string, start: number) => {
    const last = pieces[pieces.length - 1];
    if (!text.length && !quote.length && last?.kind === kind) last.items.push(spans(content));
    else {
      flush();
      pieces.push(kind === 'steps' ? { kind, start, items: [spans(content)] } : { kind, items: [spans(content)] });
    }
  };
  for (const source of stripInvisible(raw).split('\n')) {
    const original = withoutAddresses(source);
    const fence = /^\s*```/.test(original);
    if (fenced || fence) {
      if (quote.length) flush();
      literal = true;
      if (fence) fenced = !fenced;
      text.push(original.trimEnd());
      continue;
    }
    // A client's words or a draft: exactly as written, page addresses too.
    if (/^\s*>/.test(source)) {
      if (text.length) flush();
      quote.push(source.replace(/^\s*>\s?/, '').trimEnd());
      continue;
    }
    if (quote.length) flush();
    const line = original.trimEnd();
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = HEADING.exec(line)?.[1] ?? BOLD_LINE.exec(line.trim())?.[1];
    const bullet = BULLET.exec(line)?.[1];
    const step = STEP.exec(line);
    if (heading) {
      flush();
      pieces.push({ kind: 'heading', text: heading.replace(/\*\*/g, '') });
    } else if (bullet) item('bullets', bullet, 1);
    else if (step) item('steps', step[2]!, Number(step[1]));
    else text.push(line);
  }
  flush();
  return pieces;
}
