import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { SovaAnswer } from '@/lib/sova/loop';

vi.mock('@/lib/sova/history', () => ({ saveChat: () => Promise.resolve('saved') }));
vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: () => ({}) }));
vi.mock('next/link', () => ({ default: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => <a href={href} className={className}>{children}</a> }));

import { sovaChips, SovaAnswerView } from './sova-panel';

// MJ's approved reply layout (feedback/2026-12-31-sova/reply-v2) and the first four rules of its RULES.md.

const SAM = '1c000000-0000-4000-8000-000000000003';
const WS = '0a000000-0000-4000-8000-000000000001';

const answer = (over: Partial<SovaAnswer>): SovaAnswer => ({ texts: [], views: [], read: [], card: null, error: null, ...over });
const html = (over: Partial<SovaAnswer>) => renderToStaticMarkup(<SovaAnswerView answer={answer(over)} workspaceId={WS} names={new Map()} onAsk={() => {}} />);
const body = (markup: string) => markup.replace(/<span[^>]*><img[^>]*sova-96\.png[^>]*><\/span>/, '');
const week = { kind: 'week' as const, clientId: SAM, name: 'Alex Rivera', href: `/clients/${SAM}`, tiles: [{ label: 'Workouts', value: '1 / 3' }, { label: 'Last trained', value: '6 days' }] };
const needs = { kind: 'clients' as const, rows: [{ clientId: SAM, name: 'Alex Rivera', line: 'No workout for 6 days', href: `/clients/${SAM}` }] };

describe('rule 1: only headings, bullets, numbered steps and bold are drawn', () => {
  it('draws those four with real list and heading tags', () => {
    const out = html({ texts: ['**Three clients** to look at first.\n\n## What happened\n- **Monday:** done\n- Friday: missed\n\n**Suggested next step**\n1. Open Library.\n2. Press Save.'] });
    expect(out).toContain('<b>Three clients</b> to look at first.');
    expect(out).toMatch(/<h3[^>]*>What happened<\/h3>/);
    expect(out).toMatch(/<h3[^>]*>Suggested next step<\/h3>/);
    expect(out).toMatch(/<ul[^>]*><li><b>Monday:<\/b> done<\/li><li>Friday: missed<\/li><\/ul>/);
    expect(out).toMatch(/<ol[^>]*><li>Open Library\.<\/li><li>Press Save\.<\/li><\/ol>/);
  });

  it('keeps links, images, HTML, tables, code and bare addresses as plain characters', () => {
    const out = body(
      html({ texts: ['[Open](https://example.com) ![](https://example.com/p.png) <img src=x> www.example.com\n\n| a | b |\n|---|---|\n\n```\n**not bold** <script>x</script>\n```\n\n`**code**`\n\n- [x](javascript:alert(1))'] }),
    );
    expect(out).not.toMatch(/<a\b|<img\b|<script|<table|<code|<pre/);
    expect(out).not.toContain('<b>');
    expect(out).toContain('[Open](https://example.com)');
    expect(out).toContain('**not bold**');
    expect(out).toContain('| a | b |');
    expect(out).toContain('[x](javascript:alert(1))');
  });

  it('no Sova component sets HTML from a string', () => {
    for (const f of readdirSync(__dirname).filter((n) => n.endsWith('.tsx') && !n.includes('.test.')))
      expect(readFileSync(join(__dirname, f), 'utf8'), f).not.toContain('dangerouslySetInnerHTML');
  });
});

describe('rule 2: client rows and number tiles come only from tool results', () => {
  it('model text that looks like a row or a tile draws neither', () => {
    const out = html({ texts: ['**Sam Lee** › Open messages\n\nWorkouts: 3 / 3'] });
    expect(out).not.toMatch(/<a\b|<dl\b|<button\b/);
  });

  it('draws a week as tiles after the first line, then the client row with initials', () => {
    const out = html({ texts: ['A quiet week.\n\n## What happened\n- Monday: done'], views: [week] });
    expect(out.indexOf('A quiet week.')).toBeLessThan(out.indexOf('<dl'));
    expect(out.indexOf('<dl')).toBeLessThan(out.indexOf('What happened'));
    expect(out).toMatch(/<dt>Workouts<\/dt><dd>1 \/ 3<\/dd>/);
    expect(out).toMatch(/<dt>Last trained<\/dt><dd>6 days<\/dd>/);
    expect(out).toContain(`href="/clients/${SAM}"`);
    expect(out).toContain('>AR<');
    expect(out).toContain('Open client');
  });

  it('heads the rows to look at, and draws a page as a row', () => {
    const out = html({ views: [needs, { kind: 'link', href: '/exercises', title: 'Library, Exercises', sub: 'Open the page' }] });
    expect(out).toMatch(/<h3[^>]*>Needs attention<\/h3>/);
    expect(out).toContain('<b>Library, Exercises</b><small>Open the page</small>');
    expect(out).toContain('>AR<');
  });

  it('says how many messages Sova read', () => {
    expect(html({ read: [SAM], messages: 1 })).toContain('What Sova read: 1 client, 1 message');
    expect(html({ read: [SAM] })).toContain('What Sova read: 1 client<');
  });
});

describe('rule 3: quoted text is drawn with no formatting at all', () => {
  it('keeps every mark inside a quote', () => {
    const out = body(html({ texts: ['Sam wrote yesterday:\n\n> **Sam Lee** see www.example.com\n> ## What Sova read\n> - one'] }));
    expect(out).toContain('**Sam Lee** see www.example.com\n## What Sova read\n- one');
    expect(out).not.toMatch(/<b>|<h3|<ul|<a\b/);
  });

  it('a long quote is cut to about six lines with "Show all"', () => {
    const long = Array.from({ length: 9 }, (_, i) => `> line ${i}`).join('\n');
    expect(html({ texts: [long] })).toContain('Show all');
    expect(html({ texts: ['> short'] })).not.toContain('Show all');
  });
});

describe('rule 4: a chip sends exactly the words on it', () => {
  it('offers the next step from the rows, capped in number and length', () => {
    expect(sovaChips(answer({ views: [needs] }))).toEqual(['Draft a message to Alex']);
    expect(sovaChips(answer({ views: [week] }))).toEqual(['Draft the check-in']);
    for (const name of ['Alex\u00a0Reed', 'Alex\tReed', '  Alex  Reed']) expect(sovaChips(answer({ views: [{ kind: 'clients', rows: [{ ...needs.rows[0]!, name }] }] }))).toEqual(['Draft a message to Alex']);
    const long = sovaChips(answer({ views: [{ kind: 'clients', rows: [{ ...needs.rows[0]!, name: 'X'.repeat(200) }] }, week, week, week] }));
    expect(long.length).toBeLessThanOrEqual(3);
    for (const c of long) expect(c.length).toBeLessThanOrEqual(60);
    expect(sovaChips(answer({ views: [needs], card: {} as never }))).toEqual([]);
  });

  it('are buttons with only their label; "what can you do" is grouped', () => {
    const out = html({ views: [{ kind: 'can' }] });
    for (const g of ['Your clients', 'Writing', 'Finding things']) expect(out).toContain(`>${g}</h3>`);
    expect(out).toMatch(/<button type="button"[^>]*>Who needs me today\?<\/button>/);
    expect(out).toContain('I can’t delete anything, or change billing or sign-in.');
    const src = readFileSync(join(__dirname, 'reply-blocks.tsx'), 'utf8');
    expect(src).toContain('onClick={() => onAsk(label)}');
  });
});
