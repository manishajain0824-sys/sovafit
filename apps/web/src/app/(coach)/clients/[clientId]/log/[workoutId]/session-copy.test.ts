import { describe, expect, it } from 'vitest';
import {
  addLogSet,
  addStraightBlock,
  completeSet,
  emptyWorkout,
  finishLog,
  startLogFromWorkout,
  updateActual,
  type LogEdit,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { mergeDrafts, type Draft } from '@/lib/session-draft';
import { noteEdit } from './exercise-note';
import { adopt, applyEdit, hasUnsaved, keptCopy, landed, openCopy, refused, sending, startCopy, type SessionCopy } from './session-copy';

let n = 0;
const makeId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const T = '2026-12-24T10:00:00.000Z';

function log(revision: number): WorkoutLogDoc {
  let w = emptyWorkout(makeId, 'Legs');
  for (const name of ['Squat', 'Row']) w = addStraightBlock(w, { id: makeId(), name, trackingType: 'weight_reps' }, makeId);
  return { ...startLogFromWorkout(w, makeId, T), revision };
}
const exercises = (l: WorkoutLogDoc) => l.blocks.flatMap((b) => b.exercises);
const sets = (l: WorkoutLogDoc) => exercises(l).flatMap((e) => e.sets);
const weights = (l: WorkoutLogDoc | null) => (l ? sets(l).map((s) => s.actualWeightKg) : []);
const weigh = (l: WorkoutLogDoc, i: number, kg: number | null): LogEdit => {
  const id = sets(l)[i]!.id;
  return (x) => updateActual(x, id, { actualWeightKg: kg });
};
/** One edit per key, as the number box makes them: "100" is 1, 10, 100. */
const type = (c: SessionCopy, i: number, text: string) =>
  [...text].reduce((acc, _, k) => applyEdit(acc, weigh(acc.doc!, i, Number(text.slice(0, k + 1)))), c);
const note = (c: SessionCopy, ex: number, text: string) => applyEdit(c, noteEdit(exercises(c.doc!)[ex]!.id, text, T));

/** The database's rule (save_workout_log_tree_as): a higher revision is taken whole, anything else refused. */
class Server {
  history: WorkoutLogDoc[] = [];
  constructor(public doc: WorkoutLogDoc | null) {}
  save(doc: WorkoutLogDoc): boolean {
    if (this.doc && (doc.revision <= this.doc.revision || this.doc.status !== 'in_progress')) return false;
    this.doc = structuredClone(doc);
    this.history.push(this.doc);
    return true;
  }
}
/** Sends until the server has everything; returns the page's copy and whether it had to take somebody else's. */
function sync(c: SessionCopy, server: Server): { copy: SessionCopy; notices: number } {
  let notices = 0;
  for (let i = 0; hasUnsaved(c); i++) {
    if (i > 10) throw new Error('never settles');
    c = sending(c);
    if (server.save(c.doc!)) c = landed(c, c.doc!);
    else {
      const r = refused(c, structuredClone(server.doc!));
      c = r.copy;
      if (!r.own) notices += 1;
    }
  }
  return { copy: c, notices };
}

describe('the revision of unsaved edits', () => {
  it('is one step above the server copy they were built on, however many and whatever they are', () => {
    let c = type(openCopy(log(5)), 0, '100');
    expect(c.doc!.revision).toBe(6);
    c = note(note(c, 0, 'h'), 0, 'he');
    c = applyEdit(c, (l) => completeSet(l, sets(l)[1]!.id, T));
    expect(c.doc!.revision).toBe(6);
    expect(hasUnsaved(c)).toBe(true);
  });

  it('does not climb while saves fail and are retried', () => {
    let c = type(openCopy(log(5)), 0, '100');
    for (let i = 0; i < 30; i++) c = type(sending(sending(c)), 1, '45');
    expect(c.doc!.revision).toBe(6);
    expect(c.sent.length).toBeLessThanOrEqual(20);
  });

  it('an edit that changes nothing leaves the copy saved', () => {
    const c = openCopy(log(5));
    expect(applyEdit(c, (l) => l)).toBe(c);
    expect(hasUnsaved(c)).toBe(false);
  });
});

describe('two tabs', () => {
  it('one types "100", the other had saved: both show in both, and only the one behind is told', () => {
    const server = new Server(log(5));
    const a = type(openCopy(server.doc), 0, '100');
    const b = sync(applyEdit(openCopy(server.doc), weigh(server.doc!, 1, 60)), server);
    expect(b.notices).toBe(0);
    const synced = sync(a, server);
    expect(synced.notices).toBe(1);
    expect(weights(server.doc).slice(0, 2)).toEqual([100, 60]);
    expect(weights(synced.copy.doc)).toEqual(weights(server.doc));
  });

  it('two saves of the same revision with different numbers are never taken for each other', () => {
    const server = new Server(log(5));
    const a = sending(type(openCopy(server.doc), 0, '100'));
    sync(type(openCopy(server.doc), 0, '90'), server);
    expect(server.doc!.revision).toBe(a.doc!.revision);
    expect(refused(a, server.doc!).own).toBe(false);
  });

  it('offline for a while, then back when the other tab has saved', () => {
    const server = new Server(log(5));
    let a = openCopy(server.doc);
    for (const kg of ['100', '105', '110']) a = sending(type(a, 0, kg)); // three saves that never arrive
    a = sending(note(a, 0, 'slow down'));
    sync(note(type(openCopy(server.doc), 1, '60'), 1, 'other tab'), server);
    const { copy, notices } = sync(a, server);
    expect(notices).toBe(1);
    expect(weights(server.doc).slice(0, 2)).toEqual([110, 60]);
    expect(exercises(server.doc!).map((e) => e.note)).toEqual(['slow down', 'other tab']);
    expect(copy.doc!.revision).toBe(server.doc!.revision);
  });

  it('clearing a note while behind clears it on the newer copy and keeps the rest', () => {
    const first = openCopy(log(5));
    const server = new Server(noteEdit(exercises(first.doc!)[0]!.id, 'old', T)(first.doc!));
    const a = note(openCopy(server.doc), 0, '');
    sync(type(openCopy(server.doc), 1, '60'), server);
    sync(a, server);
    expect(exercises(server.doc!)[0]!.note).toBeNull();
    expect(weights(server.doc)[1]).toBe(60);
  });

  it('Finish from a tab that is behind finishes with the other tab\'s numbers in it', () => {
    const server = new Server(log(5));
    const tick = sets(server.doc!)[0]!.id;
    let a = applyEdit(openCopy(server.doc), (l) => completeSet(l, tick, T));
    a = applyEdit(a, (l) => finishLog(l, T));
    sync(type(openCopy(server.doc), 1, '60'), server);
    sync(a, server);
    expect(server.doc!.status).toBe('completed');
    expect(weights(server.doc)[1]).toBe(60);
  });
});

describe('a save on its way while typing goes on', () => {
  it('lands: only what was typed after it is still unsaved, one step above it', () => {
    let c = sending(type(openCopy(log(5)), 0, '10'));
    const onItsWay = c.doc!;
    c = applyEdit(c, weigh(onItsWay, 0, 100));
    c = landed(c, onItsWay);
    expect(c.unsaved).toHaveLength(1);
    expect(c.doc!.revision).toBe(7);
    expect(weights(c.doc)[0]).toBe(100);
  });

  it('lands without a reply, then more is typed: its own save is recognised and the newer number still saves', () => {
    const server = new Server(log(5));
    let c = sending(type(openCopy(server.doc), 0, '10'));
    server.save(c.doc!);
    c = applyEdit(c, weigh(c.doc!, 0, 100));
    const r = sync(c, server);
    expect(r.notices).toBe(0);
    expect(weights(server.doc)[0]).toBe(100);
    expect(server.doc!.revision).toBe(7);
  });

  it('any of several failed saves may be the one that landed', () => {
    const server = new Server(log(5));
    let c = sending(type(openCopy(server.doc), 0, '10'));
    c = sending(type(c, 0, '20'));
    server.save(c.doc!);
    c = sending(type(c, 0, '30'));
    const r = sync(c, server);
    expect(r.notices).toBe(0);
    expect(weights(server.doc)[0]).toBe(30);
  });

  it('a lost reply to Finish is not taken for a save in progress: the page takes the ended session', () => {
    const server = new Server(log(5));
    let c = applyEdit(openCopy(server.doc), (l) => completeSet(l, sets(l)[0]!.id, T));
    c = sending(applyEdit(c, (l) => finishLog(l, T)));
    server.save(c.doc!);
    const r = refused(c, server.doc!);
    expect(r.own).toBe(false);
    expect(r.copy.doc!.status).toBe('completed');
    expect(hasUnsaved(r.copy)).toBe(false);
  });

  it('lands after the page took a newer server copy: the newer copy stays the base', () => {
    const server = new Server(log(5));
    let c = sending(type(openCopy(server.doc), 0, '10'));
    const mine = c.doc!;
    server.save(mine);
    sync(type(openCopy(server.doc), 1, '60'), server);
    c = landed(adopt(c, server.doc!), mine);
    expect(c.server).toBe(server.doc);
    expect(hasUnsaved(c)).toBe(false);
    expect(weights(c.doc).slice(0, 2)).toEqual([10, 60]);
  });
});

describe('Start session', () => {
  it('starts at revision 1 and stays there until the server has it, sets typed meanwhile included', () => {
    const server = new Server(null);
    let c = sending(startCopy(log(0)));
    expect(c.doc!.revision).toBe(1);
    const started = c.doc!;
    c = type(c, 0, '40');
    expect(c.doc!.revision).toBe(1);
    server.save(started); // landed, reply lost
    const r = sync(c, server);
    expect(r.notices).toBe(0);
    expect(weights(server.doc)[0]).toBe(40);
    expect(server.doc!.revision).toBe(2);
  });

  it('keeps a set typed before the reply on the device, one step above the started copy', () => {
    const c = sending(startCopy(log(0)));
    expect(keptCopy(c)).toBeNull();
    const kept = keptCopy(type(c, 0, '40'))!;
    expect(kept.doc.revision).toBe(kept.base.revision + 1);
    const m = mergeDrafts(c.doc!, [{ ...kept, userId: 'u', tabId: 't', savedAt: 0 }]);
    expect(weights(m.doc)[0]).toBe(40);
  });
});

describe('copies kept on the device', () => {
  const asDraft = (c: SessionCopy): Draft => ({ ...keptCopy(c)!, userId: 'u', tabId: 't', savedAt: 0 });

  it('nothing is kept once saved or ended', () => {
    const c = type(openCopy(log(5)), 0, '40');
    expect(keptCopy(landed(sending(c), c.doc!))).toBeNull();
    const ticked = applyEdit(c, (l) => completeSet(l, sets(l)[0]!.id, T));
    expect(keptCopy(applyEdit(ticked, (l) => finishLog(l, T)))).toBeNull();
  });

  it('page closed while "10" was on its way and "100" typed: opening again shows 100', () => {
    const server = new Server(log(5));
    let c = sending(type(openCopy(server.doc), 0, '10'));
    server.save(c.doc!);
    c = applyEdit(c, weigh(c.doc!, 0, 100));
    const m = mergeDrafts(server.doc!, [asDraft(c)]);
    expect(m.partial).toBe(false);
    const opened = adopt(openCopy(server.doc), server.doc!, { doc: m.doc, unsaved: m.unsaved.map((u) => u.edit), shape: m.shapeChanged });
    expect(opened.doc!.revision).toBe(server.doc!.revision + 1);
    sync(opened, server);
    expect(weights(server.doc)[0]).toBe(100);
  });

  it('a copy kept by the version before this rule (its revision climbed) is sent one step above the server too', () => {
    const base = log(5);
    const old = { ...weigh(base, 0, 100)(base), revision: 19 };
    const m = mergeDrafts(base, [{ base, doc: old, userId: 'u', tabId: 't', savedAt: 0 }]);
    const c = adopt(openCopy(base), base, { doc: m.doc, unsaved: m.unsaved.map((u) => u.edit), shape: m.shapeChanged });
    expect(c.doc!.revision).toBe(6);
  });

  it('remembers added sets of a kept copy until a save that had them lands', () => {
    const base = log(5);
    let c = sending(type(openCopy(base), 0, '10'));
    const early = c.doc!;
    const withSet = addLogSet(early, exercises(early)[0]!.id, makeId, T);
    c = adopt(c, base, { doc: withSet, unsaved: c.unsaved, shape: true });
    c = landed(c, early);
    expect(c.shape).toBe(true);
    expect(hasUnsaved(c)).toBe(true);
    c = sending(c);
    expect(landed(c, c.doc!).shape).toBe(false);
  });
});

describe('any order of typing, slow, failed and lost saves in three tabs', () => {
  // Each tab types only in its own set, so whatever the network does every tab's last number must be on the server.
  it('loses no number (300 random runs)', () => {
    let seed = 7;
    const rnd = (k: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648) >> 8) % k;
    for (let run = 0; run < 300; run++) {
      const server = new Server(log(1 + rnd(9)));
      const tabs = [0, 1, 2].map(() => ({ copy: openCopy(server.doc), flying: null as WorkoutLogDoc | null, last: null as number | null }));
      for (let step = 0; step < 40; step++) {
        const i = rnd(3);
        const t = tabs[i]!;
        const what = rnd(6);
        if (what < 3) {
          t.last = 1 + rnd(200);
          t.copy = applyEdit(t.copy, weigh(t.copy.doc!, i, t.last));
        } else if (!t.flying && hasUnsaved(t.copy)) {
          t.copy = sending(t.copy);
          t.flying = t.copy.doc;
        } else if (t.flying) {
          const doc = t.flying;
          t.flying = null;
          if (what === 3) continue; // never reached the server
          const took = server.save(doc);
          if (what === 4) continue; // reached it, reply lost
          t.copy = took ? landed(t.copy, doc) : refused(t.copy, structuredClone(server.doc!)).copy;
        }
      }
      for (const t of tabs) t.copy = sync(t.copy, server).copy;
      tabs.forEach((t, i) => expect(weights(server.doc)[i], `run ${run} tab ${i}`).toBe(t.last));
      const revisions = server.history.map((d) => d.revision);
      expect(new Set(revisions).size).toBe(revisions.length);
    }
  });
});
