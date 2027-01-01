import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { ChatMediaView } from '@/components/messages/chat-media-view';
import { signGroupPhotos } from '@/lib/groups-api';
import { groupJumpKey, requestJump } from '@/lib/pending-jump';
import { useGroupNames } from '@/lib/use-group-names';

/** A group's photos by month; "Show in chat" opens the group chat at the photo's message. */
export default function GroupMedia() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const { me, nameOf } = useGroupNames(groupId);
  const sign = useCallback((paths: string[]) => signGroupPhotos(paths, () => undefined), []);
  return (
    <ChatMediaView
      chat={{ kind: 'group', id: groupId }}
      me={me}
      nameOf={nameOf}
      sign={sign}
      fallback={`/messages/members/${groupId}`}
      thisMonth
      emptyLine="Photos sent in this group appear here. They are kept for 90 days."
      onShowInChat={(id) => {
        requestJump(groupJumpKey(groupId), id);
        router.dismissTo(`/messages/group/${groupId}`);
      }}
    />
  );
}
