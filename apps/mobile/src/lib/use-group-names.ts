// The names of a group's members, for Search and Media (who sent each message).
import { useCallback, useEffect, useState } from 'react';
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
  const nameOf = useCallback((id: string) => senderName(info?.members ?? [], id), [info]);
  return { me, nameOf };
}
