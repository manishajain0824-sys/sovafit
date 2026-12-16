import { describe, expect, it } from 'vitest';
import { parsePushData } from '../../src/push/data';
import type { ServerPushType } from '../../src/push/data';
import { groupOutbox } from '../../src/push/group';
import type { OutboxGroup, OutboxRowInput } from '../../src/push/group';
import { messagePreviewBody, pushText } from '../../src/push/text';

const U = '00000000-0000-4000-8000-000000000001';
const W = '11111111-1111-4111-8111-111111111111';
const L = '22222222-2222-4222-8222-222222222222';
const P = '33333333-3333-4333-8333-333333333333';
const C = '44444444-4444-4444-8444-444444444444';
const M = '55555555-5555-4555-8555-555555555555';
const N = '66666666-6666-4666-8666-666666666666';
const F = '77777777-7777-4777-8777-777777777777';

let seq = 0;
const row = (type: ServerPushType, data: unknown, groupKey = `${type}:k`): OutboxRowInput => {
  seq += 1;
  return { id: `r${seq}`, userId: U, type, groupKey, data, createdAt: new Date(Date.UTC(2026, 10, 9, 10, seq)).toISOString() };
};
const groupOf = (rows: OutboxRowInput[]): OutboxGroup => {
  const { groups, invalid } = groupOutbox(rows);
  expect(invalid).toEqual([]);
  expect(groups).toHaveLength(1);
  return groups[0]!;
};
const one = (type: ServerPushType, data: unknown) => groupOf([row(type, data)]);
const msgs = (n: number) => groupOf(Array.from({ length: n }, () => row('message', { actorName: 'Luca', conversationId: C })));
const actorId = (i: number) => `10000000-0000-4000-8000-00000000000${i}`;
const activity = (kind: 'reaction' | 'comment' | 'reply') => (names: string[]) =>
  groupOf(
    names.map((actorName, i) =>
      row('community_activity', { actorId: actorId(i), actorName, postId: P, activity: kind, notificationId: N }, `community_activity:${kind}:${P}`),
    ),
  );
const reactions = activity('reaction');
const comments = activity('comment');
const replies = activity('reply');

describe('pushText', () => {
  it.each<[ServerPushType, unknown, string, string]>([
    ['workout_assigned', { actorName: 'Luca', name: 'Strength Block' }, 'New workout assigned', 'Luca assigned you Strength Block.'],
    ['workout_changed', { actorName: 'Luca', workoutId: W, workoutName: 'Upper A' }, "Today's workout changed", 'Luca updated Upper A.'],
    ['daily_reminder', { workoutId: W, workoutName: 'Upper A', more: 0 }, 'Today: Upper A', 'Your workout is ready. Tap to start.'],
    ['daily_reminder', { workoutId: W, workoutName: 'Upper A', more: 1 }, 'Today: Upper A + 1 more', 'Your workout is ready. Tap to start.'],
    ['coach_logged', { actorName: 'Luca', logId: L }, 'Luca logged your session', 'Your sticker is waiting.'],
    ['message', { actorName: 'Luca', conversationId: C }, 'Message from Luca', 'Luca sent you a message.'],
    ['workout_comment', { actorName: 'Luca', logId: L, workoutName: 'Upper A' }, 'Comment on your workout', 'Luca commented on Upper A.'],
    ['meal_comment', { actorName: 'Luca', mealId: M, mealName: 'lunch' }, 'Comment on your meal', 'Luca commented on your lunch.'],
    ['food_targets', { actorName: 'Luca' }, 'New food targets', 'Luca updated your daily targets.'],
    ['form_request', { actorName: 'Luca', formId: F, name: 'Initial client interview', minutes: 10, reminder: false }, 'Luca sent you a form', 'Initial client interview · about 10 min'],
    ['form_request', { actorName: 'Luca', formId: F, name: 'Initial client interview', minutes: 10, reminder: true }, 'Reminder from Luca', 'Initial client interview · about 10 min'],
    ['form_request', { actorName: '', formId: F, name: 'Intake', minutes: 1, reminder: false }, 'Your coach sent you a form', 'Intake · about 1 min'],
    ['form_request', { actorName: 'Luca', formId: F, name: '', minutes: 4, reminder: false }, 'Luca sent you a form', 'New form from Luca · about 4 min'],
    ['form_request', { actorName: 'Luca', formId: F, name: '', minutes: 4, reminder: true }, 'Reminder from Luca', 'A form from Luca is waiting for you · about 4 min'],
    ['checkin_sent', { actorName: 'Luca', formId: F }, 'Your weekly check-in', 'Luca sent your weekly check-in.'],
    ['checkin_sent', { actorName: '', formId: F, title: 'T', body: 'B' }, 'T', 'B'],
    ['checkin_reminder', { actorName: 'Luca', formId: F }, 'Check-in', 'Your check-in is waiting whenever you have a minute.'],
    ['nudge', { key: 'quiet_week', title: 'Checking in', body: 'Anything your coach can help with?', workoutId: null }, 'Checking in', 'Anything your coach can help with?'],
    ['task_due', { actorName: 'Luca', count: 1 }, 'Due today, from Luca', 'You have a task from Luca due today.'],
    ['task_due', { actorName: 'Luca', count: 3 }, 'Due today, from Luca', 'You have 3 tasks from Luca due today.'],
    ['task_due', { actorName: '', count: 1 }, 'Due today', 'You have a task from your coach due today.'],
    ['group_message', { groupId: F, groupName: 'Morning runners' }, 'Morning runners', 'New messages in Morning runners.'],
    ['group_message', { groupId: F, groupName: ' ' }, 'Group chat', 'New messages in your group.'],
    [
      'community_coach_post',
      { actorName: 'Luca', postId: P, communityName: 'Luca Banks Coaching' },
      'Community',
      'Luca posted in Luca Banks Coaching.',
    ],
  ])('%s text', (type, data, title, body) => expect(pushText(one(type, data))).toEqual({ title, body }));

  it('three messages', () => expect(pushText(msgs(3)).body).toBe('Luca sent you 3 messages.'));

  it('community reactions', () => {
    expect(pushText(reactions(['Sam'])).body).toBe('Sam reacted to your post.');
    expect(pushText(reactions(['Sam', 'Ana'])).body).toBe('Sam and 1 other reacted to your post.');
    expect(pushText(reactions(['Sam', 'Ana', 'Bo', 'Cy', 'Di'])).body).toBe('Sam and 4 others reacted to your post.');
    expect(pushText(comments(['Sam', 'Ana'])).body).toBe('Sam and 1 other commented on your post.');
    expect(pushText(comments(['Sam'])).title).toBe('Community');
    expect(pushText(replies(['Sam'])).body).toBe('Sam replied to your comment.');
    expect(pushText(replies(['Sam', 'Ana', 'Lee'])).body).toBe('Sam and 2 others replied to your comment.');
  });

  it('counts people, not reactions', () => {
    const g = groupOf([
      row('community_activity', { actorId: actorId(1), actorName: 'Sam', postId: P, activity: 'reaction', notificationId: N }, 'k'),
      row('community_activity', { actorId: actorId(1), actorName: 'Sam', postId: P, activity: 'reaction', notificationId: N }, 'k'),
    ]);
    expect(pushText(g).body).toBe('Sam reacted to your post.');
  });

  it('empty coach name falls back', () => {
    expect(pushText(one('message', { actorName: '', conversationId: C }))).toEqual({
      title: 'Message from your coach',
      body: 'Your coach sent you a message.',
    });
    expect(pushText(one('coach_logged', { actorName: ' ', logId: L }))).toEqual({
      title: 'Your coach logged your session',
      body: 'Your sticker is waiting.',
    });
    expect(pushText(one('food_targets', { actorName: '' })).body).toBe('Your coach updated your daily targets.');
  });

  it('empty member name falls back to Someone', () => expect(pushText(reactions([''])).body).toBe('Someone reacted to your post.'));

  it('never includes content', () => {
    const fullMessageData = { actorName: 'Luca', conversationId: C, body: 'Your weigh-in was 82 kg', weightKg: 82 };
    expect(Object.keys(parsePushData('message', fullMessageData)!)).toEqual(['actorName', 'conversationId']);
    expect(JSON.stringify(pushText(one('message', fullMessageData)))).not.toContain('82');
  });

  describe('message preview', () => {
    const C1 = { actorName: 'Luca', conversationId: C };
    it('shows the text as the body', () => {
      expect(pushText(one('message', C1), { text: 'Great job today!', photos: 0 })).toEqual({
        title: 'Message from Luca',
        body: 'Great job today!',
      });
    });
    it('collapses newlines and trims', () => expect(messagePreviewBody({ text: '  a\n\n b\t c ', photos: 0 })).toBe('a b c'));
    it('truncates long text with an ellipsis', () => {
      const out = messagePreviewBody({ text: 'x'.repeat(300), photos: 0 });
      expect([...out]).toHaveLength(140);
      expect(out.endsWith('…')).toBe(true);
      expect(messagePreviewBody({ text: 'y'.repeat(140), photos: 0 })).toBe('y'.repeat(140));
    });
    it('labels photo-only messages', () => {
      expect(messagePreviewBody({ text: ' ', photos: 1 })).toBe('Sent a photo');
      expect(messagePreviewBody({ text: '', photos: 3 })).toBe('Sent photos');
    });
    it('grouped: count plus the latest text', () => {
      expect(pushText(msgs(3), { text: 'See you Monday', photos: 0 }).body).toBe('Luca sent 3 messages. Latest: See you Monday');
    });
    it('without a preview keeps the generic text', () => expect(pushText(one('message', C1)).body).toBe('Luca sent you a message.'));
    it('other types ignore a preview', () => {
      expect(pushText(one('food_targets', { actorName: 'Luca' }), { text: 'secret', photos: 0 }).body).not.toContain('secret');
    });
  });
});
