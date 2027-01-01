import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { SovaAnswer } from '@/lib/sova/loop';

vi.mock('@/lib/sova/history', () => ({ saveChat: () => Promise.resolve('saved') }));
vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: () => ({}) }));
vi.mock('next/link', () => ({ default: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => <a href={href} className={className}>{children}</a> }));

import { SovaAnswerView } from './sova-panel';

const SAM = '1c000000-0000-4000-8000-000000000003';
const WS = '0a000000-0000-4000-8000-000000000001';

const answer = (over: Partial<SovaAnswer>): SovaAnswer => ({ texts: [], views: [], read: [], card: null, error: null, ...over });

describe('Sova answer: plain text, links only from our table', () => {
  it('model text with HTML, images and links stays inert text', () => {
    const html = renderToStaticMarkup(
      <SovaAnswerView
        answer={answer({ texts: ['<img src=x onerror=alert(1)> ![p](https://e.vil/p.png) [go](javascript:alert(1)) <a href="https://e.vil">x</a> <script>x</script> /api/sign-out'] })}
        workspaceId={WS}
        names={new Map()}
      />,
    );
    expect(html).not.toMatch(/<img(?![^>]*src="\/sova\/sova-96\.png")/);
    expect(html).not.toMatch(/<a\b/);
    expect(html).not.toMatch(/<script/);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('draws rows and links from the read tools, the draft as a quote, and what Sova read', () => {
    const html = renderToStaticMarkup(
      <SovaAnswerView
        answer={answer({
          texts: ['Here is a draft for Sam:\n\n> Great work this week, Sam.'],
          views: [
            { kind: 'clients', rows: [{ clientId: SAM, name: 'Sam Lee', line: 'Sent a message yesterday', href: `/clients/${SAM}` }] },
            { kind: 'link', href: `/messages/${SAM}`, title: 'Sam Lee', sub: 'Open messages', person: true },
          ],
          read: [SAM],
        })}
        workspaceId={WS}
        names={new Map([[SAM, 'Sam Lee']])}
      />,
    );
    expect([...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1])).toEqual([`/clients/${SAM}`, `/messages/${SAM}`]);
    expect(html).toContain('Great work this week, Sam.');
    expect(html).toContain('What Sova read: 1 client');
    expect(html).toContain('title="Sam Lee"');
  });

  it('a client who switched Sova off: the drawn words, a link to Messages, and nothing read', () => {
    const html = renderToStaticMarkup(
      <SovaAnswerView answer={answer({ views: [{ kind: 'off', clientId: SAM, firstName: 'Maya', href: `/messages/${SAM}` }] })} workspaceId={WS} names={new Map()} />,
    );
    expect(html).toContain('Maya has turned off AI for their data, so I can’t read their workouts or messages or draft a reply for them. You can write to them yourself.');
    expect(html.split(/<[^>]*>/).join('')).toContain('Open Maya’s messages');
    expect(html).toContain(`href="/messages/${SAM}"`);
    expect(html).toContain('What Sova read: nothing for Maya');
    expect(html).not.toContain('What Sova read: 0');
  });

  it('the send button stays solid primary as drawn, even while there is nothing to send', () => {
    const css = readFileSync(join(__dirname, 'sova.module.css'), 'utf8');
    const disabled = /\.go:disabled \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(disabled).not.toMatch(/opacity/);
    expect(css).toMatch(/\.go \{[^}]*background: var\(--ct-primary\)/);
  });
});
