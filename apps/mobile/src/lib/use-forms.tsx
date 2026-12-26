// The client's questionnaires on the phone (boards QN6, QN7): one queue of answers per signed-in user (form-queue.ts),
// the Today tile's form and one form with its answers. The server's copy is saved on the phone, so the tile and the form
// open without signal; the phone's taps sit on top until the server has them.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import type { FormAnswer, FormAnswers } from '@caltracker/shared';
import { useLive } from './community-live';
import { createFormQueue, pendingAnswers, pendingForm, saveState, type FormOp, type FormQueue, type SaveState } from './form-queue';
import { fetchForm, fetchMyForms, sendFormOp, type FormWithAnswers } from './forms-api';
import { formTile, mergeAnswers, type FormRow, type FormTile } from './forms-logic';
import { sendAsForm } from './send-as';
import { useCachedLoad } from './use-cached-load';
import { useSession } from './session';

const listKey = (userId: string, workspaceId: string) => `caltracker.forms.${userId}.${workspaceId}`;
const formKey = (userId: string, formId: string) => `caltracker.form.${userId}.${formId}`;

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  void AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => undefined);
}

type FormsContext = {
  userId: string;
  items: FormOp[];
  offline: boolean;
  /** Forms the server refused a write to (sent from elsewhere, deleted, client removed): the screen says so. */
  refused: ReadonlySet<string>;
  /** Forms whose send the server confirmed in this session (until the lists read again they may still say otherwise). */
  sent: ReadonlySet<string>;
  /** Bumped when the server confirms a progress or a send, so lists read again. */
  confirmed: number;
  answer: (formId: string, questionId: string, value: FormAnswer) => void;
  progress: (formId: string, progress: number) => void;
  submit: (formId: string) => void;
  flush: () => void;
  /** A one-off line for Today's toast after a send ("Sent to Luca"); cleared once shown. */
  notice: string | null;
  setNotice: (notice: string | null) => void;
};

const Ctx = createContext<FormsContext | null>(null);

/** Holds the queue for the signed-in user (wraps the signed-in screens). */
export function FormsProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  if (!userId) return <>{children}</>;
  return (
    <Loaded key={userId} userId={userId}>
      {children}
    </Loaded>
  );
}

function Loaded({ userId, children }: { userId: string; children: ReactNode }) {
  const [items, setItems] = useState<FormOp[]>([]);
  const [offline, setOffline] = useState(false);
  const [refused, setRefused] = useState<ReadonlySet<string>>(new Set());
  const [confirmed, setConfirmed] = useState(0);
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const box = useRef<FormQueue | null>(null);

  useEffect(() => {
    const q = createFormQueue({
      storage: AsyncStorage,
      userId,
      send: sendAsForm(userId, sendFormOp),
      onChange: (list, off) => {
        setItems(list);
        setOffline(off);
      },
      onSent: (op) => {
        if (op.kind === 'submit') setSent((x) => new Set(x).add(op.formId));
        if (op.kind !== 'answer') setConfirmed((n) => n + 1);
      },
      onRefused: (op) => {
        setRefused((s) => new Set(s).add(op.formId));
        setConfirmed((n) => n + 1);
      },
    });
    box.current = q;
    void q.load().then(() => q.flush());
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void q.flush());
    return () => {
      sub.remove();
      q.stop();
      box.current = null;
    };
  }, [userId]);

  const value = useMemo<FormsContext>(
    () => ({
      userId,
      items,
      offline,
      refused,
      sent,
      confirmed,
      answer: (f, q, v) => void box.current?.answer(f, q, v),
      progress: (f, p) => void box.current?.progress(f, p),
      submit: (f) => void box.current?.submit(f),
      flush: () => void box.current?.flush(),
      notice,
      setNotice,
    }),
    [userId, items, offline, refused, sent, confirmed, notice],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function useFormsContext(): FormsContext | null {
  return useContext(Ctx);
}

/**
 * The Today tile's form (QN6): the oldest form sent to the client and not yet sent back, with the phone's own progress
 * on top. Read each time Today comes into view, on pull to refresh, when the coach sends one (Realtime) and when the
 * server confirms a send. Null: no tile.
 */
export function useFormTile(refreshKey: number): FormTile | null {
  const ctx = useFormsContext();
  const { workspace } = useSession();
  const workspaceId = workspace?.workspaceId ?? null;
  const userId = ctx?.userId ?? null;
  const [live, setLive] = useState(0);
  const key = userId && workspaceId ? listKey(userId, workspaceId) : null;
  const rows = useCachedLoad<FormRow[]>(
    key,
    () => (key ? readJson<FormRow[]>(key) : Promise.resolve(null)),
    async () => {
      const fresh = await fetchMyForms(userId!, workspaceId!);
      writeJson(key!, fresh);
      return fresh;
    },
    refreshKey + live + (ctx?.confirmed ?? 0),
  );
  useLive(userId ? [{ table: 'client_forms', filter: `client_id=eq.${userId}` }] : [], () => setLive((n) => n + 1));
  const items = ctx?.items;
  const sent = ctx?.sent;
  return useMemo(() => {
    if (!rows.data || !items) return null;
    return formTile(rows.data, (id) => {
      const p = pendingForm(items, id);
      return sent?.has(id) ? { answered: true, progress: p?.progress ?? 0, submitted: true } : p;
    });
  }, [rows.data, items, sent]);
}

export type UseForm = {
  status: 'loading' | 'ready' | 'missing' | 'error';
  /** The server answered (or couldn't be reached and the saved copy stands): where the form opens can be decided. */
  settled: boolean;
  form: FormRow | null;
  answers: FormAnswers;
  /** The phone's own progress on top of the server's. */
  progress: number;
  /** In the phone's queue to be sent (or already sent). */
  submitted: boolean;
  saveState: SaveState;
  refused: boolean;
  answer: (questionId: string, value: FormAnswer) => void;
  setProgress: (progress: number) => void;
  submit: () => void;
  reload: () => Promise<void>;
};

/** One form and its answers: the saved copy first, then the server's; the client's taps on top. */
export function useForm(formId: string): UseForm {
  const ctx = useFormsContext();
  const userId = ctx?.userId ?? null;
  const [loaded, setLoaded] = useState<{ status: UseForm['status']; data: FormWithAnswers | null; settled: boolean }>({ status: 'loading', data: null, settled: false });
  // This screen's taps (kept after the queue sends them, until the server's copy is read again).
  const [taps, setTaps] = useState<FormAnswers>({});
  const tapsRef = useRef(taps);
  tapsRef.current = taps;

  const reload = useCallback(async () => {
    if (!userId) return;
    const cached = await readJson<FormWithAnswers>(formKey(userId, formId));
    if (cached?.form) setLoaded((l) => (l.data ? l : { status: 'ready', data: cached, settled: false }));
    try {
      const fresh = await fetchForm(formId);
      if (!fresh) {
        setLoaded({ status: 'missing', data: null, settled: true });
        return;
      }
      writeJson(formKey(userId, formId), fresh);
      setLoaded({ status: 'ready', data: fresh, settled: true });
    } catch {
      setLoaded((l) => (l.data ? { ...l, settled: true } : { status: 'error', data: null, settled: true }));
    }
  }, [userId, formId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const items = ctx?.items ?? [];
  const pending = useMemo(() => pendingAnswers(items, formId), [items, formId]);
  const answers = useMemo(() => mergeAnswers(loaded.data?.answers ?? [], { ...pending, ...taps }), [loaded.data, pending, taps]);
  const local = pendingForm(items, formId);
  const form = loaded.data?.form ?? null;
  const [progressTaps, setProgressTaps] = useState(0);

  const answer = useCallback(
    (questionId: string, value: FormAnswer) => {
      setTaps((t) => ({ ...t, [questionId]: value }));
      ctx?.answer(formId, questionId, value);
      // The saved copy keeps the tap too, so the form reopens with it even before the server has it.
      if (userId) {
        void readJson<FormWithAnswers>(formKey(userId, formId)).then((c) => {
          if (!c) return;
          const rest = c.answers.filter((a) => a.questionId !== questionId);
          writeJson(formKey(userId, formId), { ...c, answers: [...rest, { questionId, value }] });
        });
      }
    },
    [ctx, formId, userId],
  );

  return {
    status: loaded.status,
    settled: loaded.settled,
    form,
    answers,
    progress: Math.max(form?.progress ?? 0, local?.progress ?? 0, progressTaps),
    submitted: form?.status === 'submitted' || Boolean(local?.submitted) || (ctx?.sent.has(formId) ?? false),
    saveState: saveState(items, formId, ctx?.offline ?? false),
    refused: ctx?.refused.has(formId) ?? false,
    answer,
    setProgress: useCallback(
      (p: number) => {
        setProgressTaps((n) => Math.max(n, p));
        ctx?.progress(formId, p);
        if (userId) {
          void readJson<FormWithAnswers>(formKey(userId, formId)).then((c) => {
            if (c) writeJson(formKey(userId, formId), { ...c, form: { ...c.form, progress: Math.max(c.form.progress, p), status: c.form.status === 'sent' ? 'in_progress' : c.form.status } });
          });
        }
      },
      [ctx, formId, userId],
    ),
    submit: useCallback(() => ctx?.submit(formId), [ctx, formId]),
    reload,
  };
}

/** Today's toast after a form is sent (b11 review: "Sent to Luca"). */
export function useFormNotice(): { notice: string | null; show: (notice: string) => void; clear: () => void } {
  const ctx = useContext(Ctx);
  return useMemo(
    () => ({ notice: ctx?.notice ?? null, show: (n: string) => ctx?.setNotice(n), clear: () => ctx?.setNotice(null) }),
    [ctx],
  );
}

