import { PUSH_GROUP_TITLES, isPushType, notificationCatalogue, type PushGroup } from './catalogue';

/**
 * Android notification channels (Android plan, task B4). One per group in Settings › Notifications, plus 'default'
 * for everything else (support's test push, on-device reminders). The phone creates them at start-up; send-push names
 * one in every FCM message (android.notification.channel_id). Channel ids are fixed forever: Android keeps each
 * person's per-channel settings under the id, so renaming one loses them. Names may change.
 */
export const DEFAULT_PUSH_CHANNEL = { id: 'default', name: 'Sovafit' } as const;

export const PUSH_CHANNELS: ReadonlyArray<{ id: PushGroup; name: string }> = (['workouts', 'coach', 'community'] as const).map(
  (id) => ({ id, name: PUSH_GROUP_TITLES[id] }),
);

/** The channel a push of `type` shows in: its Settings group, else 'default' (the test push, unknown types). */
export function pushChannelFor(type: string): string {
  return isPushType(type) ? notificationCatalogue[type].group : DEFAULT_PUSH_CHANNEL.id;
}
