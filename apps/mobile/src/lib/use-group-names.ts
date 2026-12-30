// The names of a group's members, for Search and Media (who sent each message).
import { useCallback, useEffect, useState } from 'react';
import { groupSenderLabel } from '@caltracker/shared';
import { senderName } from './group-logic';
import { loadGroup, type GroupInfo } from './groups-api';
import { useGroups } from './use-groups';

export function useGroupNames(groupId: string) {
  const me = useGroups()?.me ?? '';
  const [info, setInfo] = useState<GroupInfo | null>(null);
  useEffect(() => {
    if (!me) return;
    let live = true;
    loadGroup(groupId, me).then(
      (g) => live && setInfo(g),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [groupId, me]);
  // As over the chat's bubbles ("Coach Maya"), else the name the chat falls back to.
  const nameOf = useCallback(
    (id: string) => {
      const members = info?.members ?? [];
      const member = members.find((m) => m.userId === id);
      return groupSenderLabel({ name: member?.name ?? '', role: member?.role ?? 'client' }) || senderName(members, id);
    },
    [info],
  );
  return { me, nameOf };
}
