import { useRouter } from 'expo-router';
import { ChatMediaView } from '@/components/messages/chat-media-view';
import { COACH_CHAT_HREF, COACH_INFO_HREF } from '@/lib/coach-nav';
import { coachJumpKey, requestJump } from '@/lib/pending-jump';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useMessages } from '@/lib/use-messages';

/** The photos in the chat with the coach, by month; "Show in chat" opens the chat at the photo's message. */
export default function CoachChatMedia() {
  const router = useRouter();
  const chat = useMessages();
  const coachName = useCoachProfile()?.name.trim() || 'Your coach';
  return (
    <ChatMediaView
      chat={chat?.conversationId ? { kind: 'coach', id: chat.conversationId } : null}
      me={chat?.me ?? ''}
      nameOf={() => coachName}
      fallback={COACH_INFO_HREF}
      thisMonth={false}
      emptyLine="Photos you and your coach send appear here."
      onShowInChat={(id) => {
        requestJump(coachJumpKey, id);
        router.dismissTo(COACH_CHAT_HREF);
      }}
    />
  );
}
