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

describe.each(Object.entries(screens))('%s chat: polish wiring', (kind, screen) => {
  it('a floating header and write box, with the list running under both', () => {
    expect(screen).toMatch(/<ChatHeader\s/);
    expect(screen).toMatch(/<ChatFooter\s/);
    expect(screen).toContain('paddingTop: footerHeight + 10, paddingBottom: headerHeight + 8');
    expect(screen).toContain('{ top: headerHeight, bottom: footerHeight }');
    expect(screen).not.toContain('HeaderLine');
  });
  it('the header sub-line', () => {
    expect(screen).toContain(kind === 'group' ? 'groupMemberLine(members, me)' : "'Your coach'");
  });
});

describe('polish: comment card and write box', () => {
  it('the coach comment card shows its time', () => {
    expect(screens.coach).toContain('time={clockTime(r.comment.createdAt, timeZone)}');
  });
  it('largest text shortens the placeholder and keeps the full name for a screen reader', () => {
    expect(composer).toContain('isLargeText(fontScale)');
    expect(composer).toContain("'Message …'");
  });
});

describe('look check fixes', () => {
  const look = read('components/messages/chat-look.tsx');
  const list = read('app/(app)/messages/index.tsx');
  it('the newest message rests clear of the fade: it is no taller than the gap the list leaves', () => {
    expect(Number(/overFooter: \{ bottom: '100%', height: (\d+) \}/.exec(look)?.[1])).toBeLessThanOrEqual(10);
  });
  it('the group pull-to-refresh spinner starts above the write box', () => {
    expect(screens.group).toMatch(/<RefreshControl [^>]*progressViewOffset=\{footerHeight\}/);
  });
  it('a coach is named in the bubble as in the header', () => {
    expect(screens.group).toContain('groupSenderLabel(');
    // From the stored name, never from "Former member"; the initials stay the person's own.
    expect(screens.group).toContain("groupSenderLabel({ name: member?.name ?? '', role: member?.role ?? 'client' }) || senderName(members, id)");
    expect(screens.group).toContain('initialsOf={stored && !mine ? senderName(members, stored.senderId) : undefined}');
  });
  it('at the largest text a chat name has its own two lines, the time under it', () => {
    expect(list).toContain('numberOfLines={large ? 2 : 1}');
    expect(list).toContain('large && styles.lineStacked');
  });
});
