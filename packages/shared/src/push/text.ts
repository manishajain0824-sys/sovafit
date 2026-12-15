import type { OutboxGroup } from './group';

export type PushText = { title: string; body: string };

/** The coach's newest message of a conversation, read by the sender at send time (never stored in the outbox). */
export type MessagePreview = { text: string; photos: number };

export const MESSAGE_PREVIEW_MAX = 140;

/** One line for a lock screen: newlines collapsed, cut at MESSAGE_PREVIEW_MAX with an ellipsis; a photo-only message gets a label. */
export function messagePreviewBody(p: MessagePreview): string {
  const text = p.text.replace(/\s+/g, ' ').trim();
  if (text === '') return p.photos > 1 ? 'Sent photos' : 'Sent a photo';
  const chars = [...text];
  return chars.length > MESSAGE_PREVIEW_MAX ? `${chars.slice(0, MESSAGE_PREVIEW_MAX - 1).join('').trimEnd()}…` : text;
}

/**
 * Lock-screen text: who and what. Messages show their text (the newest one when grouped) when the sender passes a
 * `preview`; every other type never carries content (no comment or meal text, no body data or weights).
 * The coach is named by first name, or "your coach" when the name is empty.
 */
export function pushText(group: OutboxGroup, preview?: MessagePreview): PushText {
  const coach = (group.type === 'daily_reminder' || group.type === 'nudge' || group.type === 'group_message' ? '' : group.data.actorName).trim();
  const Coach = coach || 'Your coach';
  const coachLower = coach || 'your coach';
  switch (group.type) {
    case 'workout_assigned':
      return { title: 'New workout assigned', body: `${Coach} assigned you ${group.data.name}.` };
    case 'workout_changed':
      return { title: "Today's workout changed", body: `${Coach} updated ${group.data.workoutName}.` };
    case 'daily_reminder': {
      const more = group.data.more > 0 ? ` + ${group.data.more} more` : '';
      return { title: `Today: ${group.data.workoutName}${more}`, body: 'Your workout is ready. Tap to start.' };
    }
    case 'coach_logged':
      return { title: `${Coach} logged your session`, body: 'Your sticker is waiting.' };
    case 'message':
      return {
        title: `Message from ${coachLower}`,
        body: preview
          ? group.count > 1 ? `${Coach} sent ${group.count} messages. Latest: ${messagePreviewBody(preview)}` : messagePreviewBody(preview)
          : group.count > 1 ? `${Coach} sent you ${group.count} messages.` : `${Coach} sent you a message.`,
      };
    case 'workout_comment':
      return { title: 'Comment on your workout', body: `${Coach} commented on ${group.data.workoutName}.` };
    case 'meal_comment':
      return { title: 'Comment on your meal', body: `${Coach} commented on your ${group.data.mealName}.` };
    case 'food_targets':
      return { title: 'New food targets', body: `${Coach} updated your daily targets.` };
    case 'community_coach_post':
      return { title: 'Community', body: `${Coach} posted in ${group.data.communityName}.` };
    case 'community_activity': {
      const who = group.firstActorName || 'Someone';
      const others = Math.max(group.actorIds.length - 1, 0);
      const subject = others === 0 ? who : `${who} and ${others} ${others === 1 ? 'other' : 'others'}`;
      if (group.data.activity === 'reply') return { title: 'Community', body: `${subject} replied to your comment.` };
      const verb = group.data.activity === 'comment' ? 'commented on' : 'reacted to';
      return { title: 'Community', body: `${subject} ${verb} your post.` };
    }
    case 'form_request': {
      // The name only for the ready-made interview: the database sends '' for a coach's own form name, which could
      // say something private.
      const name = group.data.name.trim();
      const min = `about ${group.data.minutes} min`;
      if (group.data.reminder) {
        return {
          title: coach ? `Reminder from ${coach}` : 'Reminder from your coach',
          body: name ? `${name} · ${min}` : `A form from ${coachLower} is waiting for you · ${min}`,
        };
      }
      return { title: `${Coach} sent you a form`, body: name ? `${name} · ${min}` : `New form from ${coachLower} · ${min}` };
    }
    case 'checkin_sent':
    case 'checkin_reminder': {
      // The coach-approved wording when the row carries it (the database checked it); else the built-in line.
      const sent = group.type === 'checkin_sent';
      return {
        title: group.data.title || (sent ? 'Your weekly check-in' : 'Check-in'),
        body: group.data.body || (sent ? `${Coach} sent your weekly check-in.` : 'Your check-in is waiting whenever you have a minute.'),
      };
    }
    case 'nudge':
      return { title: group.data.title, body: group.data.body };
    case 'task_due': {
      // Never the task text: it could be about the client's health.
      const from = coach ? ` from ${coach}` : ' from your coach';
      const n = group.data.count;
      return {
        title: coach ? `Due today, from ${coach}` : 'Due today',
        body: n > 1 ? `You have ${n} tasks${from} due today.` : `You have a task${from} due today.`,
      };
    }
    case 'group_message': {
      // Never the text or who wrote it: the lock screen may be seen by others, and members' names stay in the app.
      const name = group.data.groupName.trim();
      return { title: name || 'Group chat', body: name ? `New messages in ${name}.` : 'New messages in your group.' };
    }
  }
}
