import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState, StyleSheet, View } from 'react-native';
import type { MetricTileKey } from '@caltracker/shared';
import { UndoToast } from '@/components/food/undo-toast';
import { METRIC_DELETE_METRIC_FAILED, deleteMyMetricForGood } from '@/lib/metrics-api';
import { deleteOwnMetricText } from '@/lib/metrics-view';

type Pending = { id: string; key: MetricTileKey; label: string; seq: number };

/**
 * Deleting a metric the client made: a confirm that says its entries go too, then the metric leaves the list at once
 * with "Wrist deleted · Undo" for 5 s (the app's Undo bar). The delete is sent when the bar goes, when another metric
 * is deleted, when the screen closes, or at once when the app goes to the background (so a confirmed delete isn't lost
 * if the app is then killed); Undo before that keeps everything. Undo lives on the phone only: nothing is sent until then. `hiddenKey` is the metric to leave out
 * meanwhile; `toast` goes in the screen's footer.
 */
export function useDeleteOwnMetric(onDeleted: () => void): {
  ask: (metric: { key: MetricTileKey; label: string }, entryCount: number) => void;
  hiddenKey: MetricTileKey | null;
  toast: ReactNode;
} {
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  pendingRef.current = pending;
  const done = useRef(onDeleted);
  done.current = onDeleted;
  const seq = useRef(0);

  const commit = useCallback((p: Pending) => {
    deleteMyMetricForGood(p.id)
      .then(() => done.current())
      .catch(() => {
        Alert.alert(METRIC_DELETE_METRIC_FAILED);
        done.current();
      });
  }, []);

  // Leaving the screen with the bar up: the delete the client confirmed still happens.
  useEffect(
    () => () => {
      if (pendingRef.current) commit(pendingRef.current);
    },
    [commit],
  );

  // The app leaves the foreground with the bar up: send the delete now (iOS may kill the app before the 5 s are over).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const p = pendingRef.current;
      if (state !== 'background' || !p) return;
      pendingRef.current = null;
      setPending(null);
      commit(p);
    });
    return () => sub.remove();
  }, [commit]);

  function ask(metric: { key: MetricTileKey; label: string }, entryCount: number) {
    const { title, message } = deleteOwnMetricText(metric.label, entryCount);
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete metric',
        style: 'destructive',
        onPress: () => {
          if (pendingRef.current) commit(pendingRef.current);
          seq.current += 1;
          setPending({ id: metric.key.slice('custom:'.length), key: metric.key, label: metric.label, seq: seq.current });
        },
      },
    ]);
  }

  const toast = pending ? (
    <View style={styles.toast}>
      <UndoToast
        id={pending.seq}
        message={`${pending.label} deleted`}
        testID="metric-delete-toast"
        undoTestID="metric-delete-undo"
        onUndo={() => setPending(null)}
        onHide={() => {
          const p = pendingRef.current;
          setPending(null);
          if (p) commit(p);
        }}
      />
    </View>
  ) : null;

  return { ask, hiddenKey: pending?.key ?? null, toast };
}

const styles = StyleSheet.create({
  toast: { paddingTop: 8 },
});
