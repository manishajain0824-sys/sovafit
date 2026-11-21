/**
 * PostHog knows a person by their internal user id only. These properties were sent by older builds (name, email,
 * the coach's business name, which often is a person's name). They are unset on the next identify, and the outgoing
 * guard (beforeSend) drops them if anything tries to set them again.
 */
export const LEGACY_PERSON_PROPS = ['name', 'email', 'workspace_name', '$name', '$email', 'first_name', 'last_name'] as const;
