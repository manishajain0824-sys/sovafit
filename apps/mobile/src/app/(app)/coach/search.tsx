import { useRouter } from 'expo-router';
import { ChatSearchView } from '@/components/messages/chat-search-view';
import { COACH_CHAT_HREF, COACH_INFO_HREF } from '@/lib/coach-nav';
import { coachJumpKey, requestJump } from '@/lib/pending-jump';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useMessages } from '@/lib/use-messages';

/** Search the chat with the coach; a result opens the chat at it. */
export default function CoachChatSearch() {
  const router = useRouter();
  const chat = useMessages();
  const coachName = useCoachProfile()?.name.trim() || 'Your coach';
  return (
    <ChatSearchView
      chat={chat?.conversationId ? { kind: 'coach', id: chat.conversationId } : null}
      me={chat?.me ?? ''}
      nameOf={() => coachName}
      fallback={COACH_INFO_HREF}
      onOpen={(id) => {
        requestJump(coachJumpKey, id);
        router.dismissTo(COACH_CHAT_HREF);
      }}
    />
  );
}
