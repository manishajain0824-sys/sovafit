import { ASSISTANT_PAGES, type AssistantPageTopic } from '@caltracker/shared';
import { HOW_TOS } from '@/app/(coach)/help/how-tos';

// "How do I…": the steps Sova gives are the Help page's own, never the model's.

export const HOW_TO_TITLES: Partial<Record<AssistantPageTopic, string>> = {
  invite_client: 'Invite a client',
  assign_program: 'Assign a program',
  log_session: 'Log a session in person',
  messages: 'Message a client',
  body_scan: 'Add a body scan',
};

export function howToSteps(topic: string): string[] | null {
  if (!Object.hasOwn(ASSISTANT_PAGES, topic)) return null;
  const title = HOW_TO_TITLES[topic as AssistantPageTopic];
  return HOW_TOS.find((h) => h.title === title)?.steps ?? null;
}
