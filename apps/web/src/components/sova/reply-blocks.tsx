import Link from 'next/link';
import { useState } from 'react';
import type { SovaPiece, SovaSpan } from '@/lib/sova/render';
import { ChevronIcon } from './icons';
import styles from './sova.module.css';

// The pieces of a Sova reply (MJ's reply layout, feedback/2026-12-31-sova/reply-v2). Everything is React text: nothing
// is ever set as HTML.

const words = (spans: SovaSpan[]) => spans.map((s, i) => (s.bold ? <b key={i}>{s.text}</b> : s.text));

const QUOTE_LINES = 6;
const QUOTE_CHARS = 320;

/** A quoted draft or a client's words: no formatting, cut at about six lines until asked for. */
function Quote({ text }: { text: string }) {
  const long = text.split('\n').length > QUOTE_LINES || text.length > QUOTE_CHARS;
  const [all, setAll] = useState(false);
  return (
    <div className={styles.quote}>
      <div className={long && !all ? styles.clamp : undefined}>{text}</div>
      {long && !all ? (
        <button type="button" className={styles.more} onClick={() => setAll(true)}>
          Show all
        </button>
      ) : null}
    </div>
  );
}

export function Piece({ piece }: { piece: SovaPiece }) {
  switch (piece.kind) {
    case 'heading':
      return <h3 className={styles.head}>{piece.text}</h3>;
    case 'bullets':
      return (
        <ul className={styles.list}>
          {piece.items.map((item, i) => (
            <li key={i}>{words(item)}</li>
          ))}
        </ul>
      );
    case 'steps':
      return (
        <ol className={styles.steps} start={piece.start === 1 ? undefined : piece.start} style={piece.start === 1 ? undefined : { counterReset: `sova-step ${piece.start - 1}` }}>
          {piece.items.map((item, i) => (
            <li key={i}>{words(item)}</li>
          ))}
        </ol>
      );
    case 'quote':
      return <Quote text={piece.text} />;
    default:
      return <p>{words(piece.spans)}</p>;
  }
}

const initials = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return [parts[0], parts.length > 1 ? parts[parts.length - 1] : ''].map((p) => Array.from(p ?? '')[0] ?? '').join('').toUpperCase();
};

/** A row that opens a page or a client (the client's initials in front). */
export function Row({ href, title, sub, person, onClick }: { href: string; title: string; sub: string; person?: string | undefined; onClick: () => void }) {
  return (
    <Link href={href} className={styles.row} onClick={onClick}>
      {person ? (
        <span className={styles.ini} aria-hidden="true">
          {initials(person)}
        </span>
      ) : null}
      <span className={styles.grow}>
        <b>{title}</b>
        <small>{sub}</small>
      </span>
      <span className={styles.chev}>
        <ChevronIcon />
      </span>
    </Link>
  );
}

export function Tiles({ tiles, className }: { tiles: { label: string; value: string }[]; className?: string | undefined }) {
  return tiles.length ? (
    <dl className={className ? `${styles.stats} ${className}` : styles.stats}>
      {tiles.map((t) => (
        <div key={t.label}>
          <dt>{t.label}</dt>
          <dd>{t.value}</dd>
        </div>
      ))}
    </dl>
  ) : null;
}

/** A chip asks exactly the words on it. */
export function Chips({ labels, onAsk }: { labels: string[]; onAsk: (label: string) => void }) {
  return labels.length ? (
    <div className={styles.wrap}>
      {labels.map((label) => (
        <button key={label} type="button" className={styles.pill} onClick={() => onAsk(label)}>
          {label}
        </button>
      ))}
    </div>
  ) : null;
}

const CAN: { title: string; labels: string[] }[] = [
  { title: 'Your clients', labels: ['Who needs me today?', 'Summarise a week'] },
  { title: 'Writing', labels: ['Draft a reply'] },
  { title: 'Finding things', labels: ['Where do I change units?', 'How do I add an exercise?'] },
];

export function WhatICanDo({ onAsk }: { onAsk: (label: string) => void }) {
  return (
    <>
      {CAN.map((g) => (
        <div key={g.title} className={styles.group}>
          <h3 className={styles.head}>{g.title}</h3>
          <Chips labels={g.labels} onAsk={onAsk} />
        </div>
      ))}
      <p className={styles.cannot}>I can’t delete anything, or change billing or sign-in.</p>
    </>
  );
}
