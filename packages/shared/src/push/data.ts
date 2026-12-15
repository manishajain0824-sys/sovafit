import { z } from 'zod';
import type { ServerPushType } from './catalogue';

export type { ServerPushType } from './catalogue';

const Uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const Name = z.string().max(200);

/**
 * What each outbox row's `data` holds: names and ids only. Message, comment and meal text, body data and weights are
 * never stored, so they can never reach a lock screen. Unknown keys are stripped.
 */
const schemas = {
  // workoutId: the workout the tap opens (a single workout, or a program's first one). Rows queued before it was
  // added have none and open the Workouts tab.
  workout_assigned: z.object({ actorName: Name, name: Name, workoutId: Uuid.optional() }),
  workout_changed: z.object({ actorName: Name, workoutId: Uuid, workoutName: Name }),
  daily_reminder: z.object({ workoutId: Uuid, workoutName: Name, more: z.number().int().nonnegative() }),
  coach_logged: z.object({ actorName: Name, logId: Uuid }),
  message: z.object({ actorName: Name, conversationId: Uuid }),
  workout_comment: z.object({ actorName: Name, logId: Uuid, workoutName: Name }),
  meal_comment: z.object({ actorName: Name, mealId: Uuid, mealName: Name }),
  food_targets: z.object({ actorName: Name }),
  community_coach_post: z.object({ actorName: Name, postId: Uuid, communityName: Name }),
  community_activity: z.object({
    actorId: Uuid,
    actorName: Name,
    postId: Uuid,
    activity: z.enum(['reaction', 'comment', 'reply']),
    notificationId: Uuid,
  }),
  task_due: z.object({ actorName: Name, count: z.number().int().positive() }),
  // The form's name and size only, never a question or an answer.
  form_request: z.object({
    actorName: Name,
    formId: Uuid,
    name: Name,
    minutes: z.number().int().positive(),
    reminder: z.boolean(),
  }),
  // A1 automations: the check-in opens its form (build 11+); title/body are the coach-approved client wording.
  checkin_sent: z.object({ actorName: Name, formId: Uuid, title: z.string().max(80).optional(), body: z.string().max(400).optional() }),
  checkin_reminder: z.object({ actorName: Name, formId: Uuid, title: z.string().max(80).optional(), body: z.string().max(400).optional() }),
  nudge: z.object({ key: Name, title: z.string().max(80), body: z.string().max(400), workoutId: Uuid.nullish() }),
  // The group's id and name only: never the message text or who wrote it (members' names stay inside the app).
  group_message: z.object({ groupId: Uuid, groupName: Name }),
} satisfies Record<ServerPushType, z.ZodType>;

/** Per-type data shapes: `PushData['message']`. */
export type PushData = { [T in ServerPushType]: z.infer<(typeof schemas)[T]> };

export function parsePushData<T extends ServerPushType>(type: T, data: unknown): PushData[T] | null {
  const r = schemas[type].safeParse(data);
  return r.success ? (r.data as PushData[T]) : null;
}
