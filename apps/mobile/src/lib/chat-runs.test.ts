import { describe, expect, it } from 'vitest';
import { chatRuns } from './chat-runs';
import type { ChatRow } from './coach-tab';

const msg = (key: string, senderId?: string): ChatRow => ({
  kind: 'message',
  key,
  item: senderId
    ? { id: key, senderId, body: key, imagePaths: [], clientMsgId: key, createdAt: '2026-12-29T17:00:00Z' }
    : { clientMsgId: key, body: key, imagePaths: [], createdAt: '2026-12-29T17:00:00Z', state: 'sending' },
});
const day = (key: string): ChatRow => ({ kind: 'day', key, label: 'Today' });
// Rows are newest first, as buildChatRows gives them to the upside-down list.
const flags = (oldestFirst: ChatRow[]) => chatRuns([...oldestFirst].reverse(), 'me');

describe('chatRuns: the first and last bubble of one person\'s run', () => {
  it('marks the oldest of a run first and the newest last', () => {
    const f = flags([msg('1', 'a'), msg('2', 'a'), msg('3', 'a'), msg('4', 'b')]);
    expect(f.get('1')).toEqual({ first: true, last: false });
    expect(f.get('2')).toEqual({ first: false, last: false });
    expect(f.get('3')).toEqual({ first: false, last: true });
    expect(f.get('4')).toEqual({ first: true, last: true });
  });

  it('a day line or a workout comment ends a run', () => {
    const comment: ChatRow = { kind: 'comment', key: 'c', title: 't', comment: {} as never };
    for (const between of [day('d'), comment]) {
      const f = flags([msg('1', 'a'), between, msg('2', 'a')]);
      expect(f.get('1')).toEqual({ first: true, last: true });
      expect(f.get('2')).toEqual({ first: true, last: true });
    }
  });

  it('a message still on its way is mine, so it joins my run', () => {
    const f = flags([msg('1', 'me'), msg('2')]);
    expect(f.get('1')).toEqual({ first: true, last: false });
    expect(f.get('2')).toEqual({ first: false, last: true });
  });
});
