import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Source-text checks: both chats draw the new look (pictures 2, 5, 6): runs, day pill, page glows, round send arrow.
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const screens = { group: read('app/(app)/messages/group/[groupId].tsx'), coach: read('app/(app)/coach/chat.tsx') };
const composer = read('components/messages/composer.tsx');

describe.each(Object.entries(screens))('%s chat: new look wiring', (kind, screen) => {
  it('each bubble learns its place in the run', () => {
    expect(screen).toContain('const runs = useMemo(() => chatRuns(rows, me), [rows, me]);');
    expect(screen).toContain('{...runs.get(r.key)}');
  });
  it('the day pill and the page glows, with no gap of the list\'s own between bubbles', () => {
    expect(screen).toContain('<DayPill label={r.label} />');
    expect(screen).toContain('<ChatBackdrop />');
    expect(screen).not.toMatch(/list: \{[^}]*gap:/);
  });
  it('only the group chat shows initials and names', () => {
    expect(/\n\s+group\n/.test(screen)).toBe(kind === 'group');
  });
});

describe('write box', () => {
  it('a round arrow in place of the word "Send", still called Send', () => {
    expect(composer).toContain('<SendArrow ');
    expect(composer).toContain('accessibilityLabel="Send"');
    expect(composer).not.toContain('>Send</Text>');
  });
});
