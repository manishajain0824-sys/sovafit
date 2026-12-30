import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChatSearchView } from '@/components/messages/chat-search-view';
import { groupJumpKey, requestJump } from '@/lib/pending-jump';
import { useGroupNames } from '@/lib/use-group-names';

/** Search one group's messages; a result opens the group chat at it. */
export default function GroupSearch() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const { me, nameOf } = useGroupNames(groupId);
  return (
    <ChatSearchView
      chat={{ kind: 'group', id: groupId }}
      me={me}
      nameOf={nameOf}
      fallback={`/messages/members/${groupId}`}
      onOpen={(id) => {
        requestJump(groupJumpKey(groupId), id);
        router.dismissTo(`/messages/group/${groupId}`);
      }}
    />
  );
}
