import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const screens = { group: read('../app/(app)/messages/group/[groupId].tsx'), private: read('../app/(app)/coach/chat.tsx') };

describe.each(Object.entries(screens))('reply wiring: %s chat', (_name, src) => {
  it('Reply in the menu and a swipe answer the same way, only where the menu offers it', () => {
    expect(src).toContain('reply: () => answer(m),');
    expect(src).toContain("const swipe = stored && menu?.items.includes('reply') && heldKey === null ? () => answer(stored) : undefined;");
  });

  it('sends the quoted id with the next message and then drops the strip', () => {
    expect(src).toContain('replyToId: replies.replyToId });\n');
    expect(src).toContain('replies.clear();');
    expect(src).toContain('reply={replies.strip(me, quoteName, urls)}');
  });

  it('shows the quote, flashes a jumped-to message and survives a far jump', () => {
    expect(src).toContain('{...replies.bubble(r.item, me, quoteName, urls)}');
    expect(src).toContain('flash={stored !== null && replies.flashId === stored.id}');
    expect(src).toContain('onScrollToIndexFailed={replies.onScrollToIndexFailed}');
  });
});

describe('reply wiring: the outbox', () => {
  it('both chats keep the quoted id with the waiting message and send it', () => {
    for (const file of ['./use-messages.tsx', './use-groups.tsx']) expect(read(file)).toContain('...(draft.replyToId ? { replyToId: draft.replyToId } : null)');
    for (const file of ['./messages-api.ts', './groups-api.ts']) {
      expect(read(file)).toContain('...(entry.replyToId ? { reply_to_id: entry.replyToId } : null)');
      expect(read(file)).toContain('insertWithReply(row,');
    }
  });
});

describe('reply wiring: swipe right belongs to the message, not to going back', () => {
  it('lets the back swipe start only at the left edge on both chats', () => {
    const app = read('../app/(app)/_layout.tsx');
    expect(app).toContain('const EDGE_BACK_ONLY = { gestureResponseDistance: { end: 40 } };');
    expect(app).toContain('<Stack.Screen name="messages/group/[groupId]" options={EDGE_BACK_ONLY} />');
    // The private chat is the root of the coach stack, so going back from it is the outer screen's gesture.
    expect(app).toContain('<Stack.Screen name="coach" options={EDGE_BACK_ONLY} />');
  });
});
