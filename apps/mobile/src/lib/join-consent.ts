// Join consent (24 Dec 2026): the phone shows the Terms, the Privacy Policy and one box for health data, and records
// who agreed. Everything is behind app_config.join_consent_enabled (off as it ships).
//
// The switch is never remembered. A read that fails or is slow means "off for now", even if it was on a minute ago: the
// screens are then exactly today's, nobody is kept from joining or from a workout, and the question comes at a later
// open. (Remembering an old "on" could show a text that was withdrawn, or ask someone with no signal.)
//
// A yes is recorded only by a screen that showed the box and the sentences, with the versions this app carries. It is
// kept on the phone with its time until the server has it. Pure, so it's unit-tested; join-consent-api.ts connects it.
import { currentAgreements, stillToAgree, type AgreementKind, type AgreementSource, type JoinAgreement, type SavedAgreement } from '@caltracker/shared';

/** The texts on the screens with the box. */
const TEXTS = ['terms', 'privacy', 'health_data'] as const satisfies readonly AgreementKind[];

/** A yes given on this phone: which version of each text, where, and when (the phone's clock). */
export type AgreementTick = {
  agreements: Partial<Record<AgreementKind, string>>;
  source: Extract<AgreementSource, 'join' | 'existing_client'>;
  agreedAt: string;
};

/** What a screen with the box shows, to save or to send with a join. */
export function agreementShown(): JoinAgreement {
  return currentAgreements(TEXTS) as JoinAgreement; // TEXTS is exactly JoinAgreement's keys (unit-tested)
}

/** The yes given by pressing Join or Continue now, with the box ticked. */
export function tickNow(source: AgreementTick['source']): AgreementTick {
  return { agreements: agreementShown(), source, agreedAt: new Date().toISOString() };
}

/** Whether something on the screen still has no yes, counting those waiting on this phone. */
export function missingAgreement(saved: readonly SavedAgreement[], waiting: readonly AgreementTick[]): boolean {
  const here = waiting.flatMap((t) => Object.entries(t.agreements).map(([kind, version]) => ({ kind, version })));
  return stillToAgree([...saved, ...here], TEXTS).length > 0;
}

/** The promise's answer, or `fallback` when it fails or takes longer than `ms`. Never throws. */
export async function orAfter<T>(ms: number, work: () => PromiseLike<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  try {
    return await Promise.race([(async () => work())(), late]);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

export const SWITCH_TIMEOUT_MS = 3000;

/** The switch: on only when the server says so now. */
export async function readSwitch(read: () => PromiseLike<unknown>, timeoutMs = SWITCH_TIMEOUT_MS): Promise<boolean> {
  return (await orAfter<unknown>(timeoutMs, read, false)) === true;
}

export const ASK_TIMEOUT_MS = 5000;

/**
 * Whether to ask a client who has already joined ("One quick thing"): the switch is on, something is missing, and no
 * workout is in progress on the server (another phone, or the coach logging). Anything unreadable or slow: don't ask.
 */
export function shouldAsk(
  source: {
    switchOn: () => PromiseLike<unknown>;
    saved: () => PromiseLike<readonly SavedAgreement[]>;
    workoutOnServer: () => PromiseLike<boolean>;
    waiting: () => PromiseLike<readonly AgreementTick[]>;
  },
  timeoutMs = ASK_TIMEOUT_MS,
): Promise<boolean> {
  return orAfter(
    timeoutMs,
    async () => {
      if ((await source.switchOn()) !== true) return false;
      const [saved, workout] = await Promise.all([source.saved(), source.workoutOnServer()]);
      if (workout) return false;
      // Last: a yes given on the join screen while the server was answering counts.
      return missingAgreement(saved, await source.waiting());
    },
    false,
  );
}

/**
 * Where "One quick thing" may be right now. `drop`: a workout in progress or unsent, or the account is gone: not
 * until the next open. A finished workout's own page is a page like any other.
 * `aside`: Delete account, which it never covers, but a question that was up stays asked
 * and covers whatever screen comes next. `cover`: anywhere else.
 */
export function questionPlace(now: { ready: boolean; hasLog: boolean; unsent: number; pathname: string }): 'cover' | 'aside' | 'drop' {
  if (!now.ready || now.hasLog || now.unsent > 0 || /^\/account-deleted(\/|$)/.test(now.pathname)) return 'drop';
  return /^\/delete-account(\/|$)/.test(now.pathname) ? 'aside' : 'cover';
}

export const CONTINUE_TIMEOUT_MS = 4000;

/**
 * Continue on "One quick thing". missing: the box isn't ticked. offline: kept on the phone, and say so once (`kept` on
 * the next press). done: let them in, also when the server refused or is slow: the yes is kept and sent later.
 */
export async function pressContinue(
  p: { ticked: boolean; kept: boolean; keep: () => void; send: () => PromiseLike<SendResult> },
  timeoutMs = CONTINUE_TIMEOUT_MS,
): Promise<'missing' | 'offline' | 'done'> {
  if (p.kept) return 'done';
  if (!p.ticked) return 'missing';
  p.keep();
  return (await orAfter<SendResult>(timeoutMs, p.send, 'kept')) === 'offline' ? 'offline' : 'done';
}

/** `caltracker.agreement.<userId>`: the yeses not sent yet (forgotten on Sign out, like every account key). */
export const agreementKey = (userId: string) => `caltracker.agreement.${userId}`;

export function parseTicks(value: string | null): AgreementTick[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value ?? '[]');
  } catch {
    return [];
  }
  return Array.isArray(parsed) ? parsed.filter(isTick) : [];
}

function isTick(v: unknown): v is AgreementTick {
  if (typeof v !== 'object' || v === null) return false;
  const { agreements, source, agreedAt } = v as Record<string, unknown>;
  if (source !== 'join' && source !== 'existing_client') return false;
  if (typeof agreedAt !== 'string' || typeof agreements !== 'object' || agreements === null) return false;
  const versions = Object.values(agreements);
  return versions.length > 0 && versions.every((x) => typeof x === 'string');
}

/** sent: the server has it. offline: no signal. kept: anything else (refused, slow, signed out); tried again later. */
export type SendResult = 'sent' | 'offline' | 'kept';

export type AgreementQueue = ReturnType<typeof createAgreementQueue>;

/** The yeses waiting on this phone, per person. Counted from the moment they are given, saved, then sent; none is dropped before the server has it. */
export function createAgreementQueue(deps: {
  storage: {
    getItem: (key: string) => Promise<string | null>;
    setItem: (key: string, value: string) => Promise<unknown>;
    removeItem: (key: string) => Promise<unknown>;
  };
  send: (userId: string, tick: AgreementTick) => Promise<SendResult>;
}) {
  const ticks = new Map<string, AgreementTick[]>();
  const loading = new Map<string, Promise<void>>();
  const flushing = new Map<string, Promise<SendResult>>();
  const list = (userId: string) => ticks.get(userId) ?? [];
  /** Goes up on Sign out: what was being read or sent then is not kept. */
  let life = 0;

  /** Reads this person's stored yeses once, before any given since. */
  function load(userId: string): Promise<void> {
    let p = loading.get(userId);
    if (!p) {
      const mine = life;
      p = deps.storage
        .getItem(agreementKey(userId))
        .catch(() => null)
        .then((stored) => void (mine === life && ticks.set(userId, [...parseTicks(stored), ...list(userId)])));
      loading.set(userId, p);
    }
    return p;
  }

  async function store(userId: string): Promise<void> {
    const now = list(userId);
    const key = agreementKey(userId);
    await (now.length > 0 ? deps.storage.setItem(key, JSON.stringify(now)) : deps.storage.removeItem(key)).catch(() => undefined);
  }

  async function sendAll(userId: string): Promise<SendResult> {
    await load(userId);
    const refused = new Set<AgreementTick>();
    for (;;) {
      const tick = list(userId).find((t) => !refused.has(t));
      if (!tick) return refused.size > 0 ? 'kept' : 'sent';
      const result = await deps.send(userId, tick).catch((): SendResult => 'kept');
      if (result === 'offline') return result;
      if (result === 'kept') {
        refused.add(tick); // stays for later, and never holds up a newer one
        continue;
      }
      ticks.set(userId, list(userId).filter((t) => t !== tick));
      await store(userId);
    }
  }

  return {
    /** Sign out: nothing given on this phone stays in memory (the stored copies go with every account key). */
    forget(): void {
      life += 1;
      ticks.clear();
      loading.clear();
      flushing.clear();
    },
    async waiting(userId: string): Promise<readonly AgreementTick[]> {
      await load(userId);
      return list(userId);
    },
    async add(userId: string, tick: AgreementTick): Promise<void> {
      ticks.set(userId, [...list(userId), tick]);
      await load(userId);
      await store(userId);
    },
    /** Sends what is waiting for this person. One at a time: overlapping calls share the answer. */
    flush(userId: string): Promise<SendResult> {
      let p = flushing.get(userId);
      if (!p) {
        const run: Promise<SendResult> = sendAll(userId).finally(() => {
          if (flushing.get(userId) === run) flushing.delete(userId);
        });
        p = run;
        flushing.set(userId, run);
      }
      return p;
    },
  };
}
