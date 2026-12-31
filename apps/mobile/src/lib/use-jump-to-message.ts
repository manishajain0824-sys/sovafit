// Scroll a chat to one message and light it up for a moment. Used by a tapped quote; message search can use it too.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { FlatList } from 'react-native';
import { jumpStep, type JumpRow } from './reply-logic';

const FLASH_MS = 1400;

export function useJumpToMessage<T extends JumpRow>({ listRef, rows, hasMore, loadEarlier }: {
  listRef: RefObject<FlatList<T> | null>;
  rows: readonly T[];
  hasMore: boolean;
  loadEarlier: () => Promise<unknown>;
}) {
  const [target, setTarget] = useState<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  // Bumped after a page was read, to look again even if nothing new came.
  const [read, setRead] = useState(0);
  const loads = useRef(0);
  const reading = useRef(false);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (target === null || reading.current) return;
    const step = jumpStep(rows, target, { hasMore, loads: loads.current });
    if (step.kind === 'load') {
      loads.current += 1;
      reading.current = true;
      loadEarlier().then(
        () => {
          reading.current = false;
          setRead((n) => n + 1);
        },
        () => {
          reading.current = false;
          setTarget(null);
        },
      );
      return;
    }
    if (step.kind === 'scroll') {
      listRef.current?.scrollToIndex({ index: step.index, viewPosition: 0.5, animated: true });
      setFlashId(target);
    }
    setTarget(null);
  }, [target, rows, hasMore, read, loadEarlier, listRef]);

  useEffect(() => {
    if (flashId === null) return;
    const timer = setTimeout(() => setFlashId(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flashId]);
  useEffect(() => () => void (retry.current && clearTimeout(retry.current)), []);

  const jump = useCallback((messageId: string) => {
    loads.current = 0;
    setTarget(messageId);
  }, []);

  /** A row far away is not measured yet: go near it first, then to it. */
  const onScrollToIndexFailed = useCallback(
    ({ index, averageItemLength }: { index: number; averageItemLength: number }) => {
      listRef.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
      if (retry.current) clearTimeout(retry.current);
      retry.current = setTimeout(() => listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true }), 120);
    },
    [listRef],
  );

  return { jump, flashId, onScrollToIndexFailed };
}
