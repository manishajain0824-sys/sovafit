import { rebaseEdits, type LogEdit, type WorkoutLogDoc } from '@caltracker/shared';
import { ownSaveLanded, type Draft } from '@/lib/session-draft';
import { dropSuperseded } from './exercise-note';

// This page's copy of a live session, and what the server is known to have. Pure: every step returns a new value.
//
// THE REVISION RULE. The server takes a whole copy when its revision is higher than the one it holds. So a copy with
// unsaved edits always carries exactly the revision of the server copy it was built on, plus one: however many keys
// were typed, whatever was edited, however often a save was retried. The server then takes it only while it still holds
// that very copy. A page that is behind (another tab or device saved meanwhile) is always refused, loads the newer copy
// and redoes its own edits on top (`refused`), so neither side's numbers are lost.
//
// Two copies can therefore carry the same revision with different content: this page's own (a save whose reply was
// lost, then more typing) or another tab's. A revision alone never says "that is mine": `refused` compares content with
// every save this page sent and heard nothing about.

type SentSave = {
  doc: WorkoutLogDoc;
  /** The unsaved edits it carried: done once it lands. */
  edits: readonly LogEdit[];
  shape: boolean;
};

export type SessionCopy = {
  /** What the page shows and saves; null before Start session. */
  readonly doc: WorkoutLogDoc | null;
  /** The server's copy as last saved or loaded; null until the server confirmed Start session. */
  readonly server: WorkoutLogDoc | null;
  /**
   * The copy Start session made. Until the server confirms it, it is the base edits are kept on the device against: the
   * session may already exist on the server, and a set typed in that moment must not be lost if the page closes.
   */
  readonly started: WorkoutLogDoc | null;
  /** The edits the server is not known to have, for `refused` to redo on its newer copy. */
  readonly unsaved: readonly LogEdit[];
  /** Saves sent since `server` that may have landed without this page hearing about it, oldest first. */
  readonly sent: readonly SentSave[];
  /** A kept copy taken whole added or removed sets (or made a pick): a refused save can only redo its numbers. */
  readonly shape: boolean;
};

/** Saves remembered while none is confirmed (offline, each retry may differ). Forgetting an old one is safe: if it is
 * the one that landed it counts as somebody else's, and the edits are redone on it. */
const MAX_SENT = 20;
/** Of those, how many go into the device's kept copy (each is a whole session). */
const MAX_SENT_KEPT = 3;

export function openCopy(server: WorkoutLogDoc | null): SessionCopy {
  return { doc: server, server, started: null, unsaved: [], sent: [], shape: false };
}

/** Start session: the first version. The server needs revision 1 or more. */
export function startCopy(doc: WorkoutLogDoc): SessionCopy {
  const first = { ...doc, revision: 1 };
  return { ...openCopy(null), doc: first, started: first };
}

const serverRevision = (c: SessionCopy) => c.server?.revision ?? 0;

/** The page has something the server is not known to have. */
export function hasUnsaved(c: SessionCopy): boolean {
  return c.doc !== null && c.doc.revision > serverRevision(c);
}

/** Applies one edit. The same copy back when it changes nothing. */
export function applyEdit(c: SessionCopy, edit: LogEdit): SessionCopy {
  if (!c.doc) return c;
  const next = edit(c.doc);
  if (next === c.doc) return c;
  // One edit per note is enough: typing in a note would otherwise pile up one per key to redo on a refused save.
  return { ...c, doc: { ...next, revision: serverRevision(c) + 1 }, unsaved: [...dropSuperseded(c.unsaved, edit), edit] };
}

/** Remembers that `c.doc` is on its way to the server. A retry of the same copy is remembered once. */
export function sending(c: SessionCopy): SessionCopy {
  if (!c.doc || c.sent.some((s) => s.doc === c.doc)) return c;
  return { ...c, sent: [...c.sent, { doc: c.doc, edits: c.unsaved, shape: c.shape }].slice(-MAX_SENT) };
}

/** The server has `doc`, a copy this page sent. Edits made since it was sent stay unsaved, one step above it. */
export function landed(c: SessionCopy, doc: WorkoutLogDoc): SessionCopy {
  const save = c.sent.find((s) => s.doc === doc);
  const done = new Set(save?.edits);
  const unsaved = c.unsaved.filter((e) => !done.has(e));
  // The page took a server copy at least as new while the save was on its way (`adopt`): that one stays the base.
  if (serverRevision(c) >= doc.revision) return { ...c, unsaved, sent: [] };
  const later = c.doc && c.doc !== doc ? { ...c.doc, revision: doc.revision + 1 } : doc;
  return { ...c, server: doc, doc: later, unsaved, sent: [], shape: save?.shape ? false : c.shape };
}

/** Takes a copy loaded from the server, with `doc` (that copy plus `unsaved`) as the page's own. */
export function adopt(
  c: SessionCopy,
  server: WorkoutLogDoc,
  own: { doc: WorkoutLogDoc; unsaved: readonly LogEdit[]; shape: boolean } = { doc: server, unsaved: [], shape: false },
): SessionCopy {
  const doc = own.doc === server ? server : { ...own.doc, revision: server.revision + 1 };
  return { ...c, server, doc, unsaved: own.unsaved, shape: own.shape };
}

/**
 * A save was refused because the server moved on; `server` is what it holds now. `own`: that is a save of this page
 * whose reply was lost, so nothing changed elsewhere. Otherwise the server's copy is taken and this page's unsaved
 * edits are redone on top. A lost reply to Finish or Discard takes the second way too: the session has ended.
 */
export function refused(c: SessionCopy, server: WorkoutLogDoc): { copy: SessionCopy; own: boolean } {
  const mine = [...c.sent].reverse().find((s) => s.doc.status === 'in_progress' && ownSaveLanded(server, s.doc));
  if (mine) return { copy: landed(c, mine.doc), own: true };
  const rebased = rebaseEdits(server, c.unsaved);
  const unsaved = rebased.unsaved.map((u) => u.edit);
  // An earlier save still on its way can't land any more: the server is past its revision.
  return { copy: { ...adopt(c, server, { doc: rebased.doc, unsaved, shape: false }), sent: [] }, own: false };
}

/** What to keep on the device while the server lacks something; null when nothing needs keeping. */
export function keptCopy(c: SessionCopy): Pick<Draft, 'base' | 'doc' | 'sent'> | null {
  const base = c.server ?? c.started;
  if (!c.doc || !base || base.id !== c.doc.id || c.doc.status !== 'in_progress' || c.doc === base || !hasUnsaved(c)) return null;
  const sent = c.sent.map((s) => s.doc).filter((d) => d !== c.doc && d !== base).slice(-MAX_SENT_KEPT);
  return { base, doc: { ...c.doc, revision: base.revision + 1 }, ...(sent.length ? { sent } : {}) };
}
