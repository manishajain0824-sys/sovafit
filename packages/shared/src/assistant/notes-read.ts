import { normalizeSearchText } from '../exercises/search';
import { clientsSaid, withoutClientNames, type NamedClient } from './client-switch';
import { stripInvisible } from './text';
import { WEEKDAY_WORDS } from './workout-args';

// A coach's own program notes, read by code (no model): weeks, days, exercise lines with their sets, rest, and the
// lines that are plainly an instruction for the client. A line is read only when every part of it is understood; any
// other line is kept whole in `left`, never half read. Nothing here matches a name to the library or saves anything.

/** One paste: about 150 short lines, a full week. */
export const NOTES_MAX_CHARS = 6000;
/** One Confirm makes at most this many workouts. */
export const NOTES_WORKOUTS_MAX = 7;
const ROWS_MAX = 40;
const NAME_MAX = 80;
const NOTE_CHARS_MAX = 200;

export type NoteSpec = {
  sets: number;
  reps: { min: number; max: number } | 'max' | null;
  seconds: number | null;
  distanceM: number | null;
  weight: { value: number; unit: 'kg' | 'lb' } | null;
  /** "20kg each": the weight is for each hand or side. */
  weightEach: boolean;
  /** "3x10 each": the reps are for each side. */
  eachSide: boolean;
  restS: number | null;
  /** "last set to failure": the last of these sets goes to max; the others keep their reps. */
  lastMax: boolean;
};

export type NoteRow = {
  id: string;
  /** The coach's own line, and the line that changed it later ("last set of pushdowns to failure"). */
  said: string[];
  name: string;
  spec: NoteSpec;
  section: string | null;
  superset: string | null;
  note: string | null;
  warmup: boolean;
  /** Read by the model, so the coach is asked to check it. */
  ai: boolean;
};
export type LeftLine = { id: string; text: string; why: 'unread' | 'limit' };
export type NoteWorkout = { id: string; day: string | null; title: string | null; weekday: number | null; optional: boolean; rows: NoteRow[]; notes: string[]; left: LeftLine[] };
export type NoteWeek = { label: string | null; workouts: NoteWorkout[] };
export type NotesRead = { lines: number; weeks: NoteWeek[] };

/** The coach's lines that hold something. */
export const noteLines = (text: string): string[] => stripInvisible(text).split(/\r\n|\r|\n|\u2028/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);

const tidy = (line: string) =>
  line
    .replace(/[×✕✖]/g, 'x')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/^\s*(?:[-*•·▪◦‣]\s*|\d{1,2}[.)]\s+)/, '')
    .trim();

// The reader runs on a coach's whole paste, on the server too, so its time must grow only in step with the text. Two
// open-ended repeats of the same characters side by side, or one tied to the end of the line, can take the square of
// it: those are read by the small steps below instead.

/** `s` without the characters `lead` matches at its start, then those `trail` matches at its end. */
function peel(s: string, lead: RegExp | null, trail: RegExp): string {
  let from = 0;
  let to = s.length;
  while (lead && from < to && lead.test(s.charAt(from))) from += 1;
  while (to > from && trail.test(s.charAt(to - 1))) to -= 1;
  return s.slice(from, to);
}
/** `s` without the spaces, and then one `sign`, at its end or start. */
function peelEnd(s: string, sign: RegExp): string {
  const t = s.trimEnd();
  const m = sign.exec(t);
  return m ? t.slice(0, m.index) : t;
}
function peelStart(s: string, signs: string): string {
  const t = s.trimStart();
  return t && signs.includes(t.charAt(0)) ? t.slice(1) : t;
}
/** What follows a word taken out of a heading: "(optional): Push" leaves "Push". */
const afterWord = (s: string) => peelStart(peelStart(s, ')'), ':-').trimStart();

// ---------------------------------------------------------------------------------------------------------------------
// One exercise line

const SECONDS = `(?:seconds?|secs?|s|")`;
const MINUTES = `(?:minutes?|mins?|min)`;
const AMOUNT =
  `(?:(?<clockM>\\d{1,2}):(?<clockS>[0-5]\\d)|(?<secs>\\d{1,4})\\s*${SECONDS}|(?<mins>\\d{1,3}(?:\\.5)?)\\s*${MINUTES}|(?<km>\\d{1,3}(?:\\.\\d{1,3})?)\\s*km|(?<metres>\\d{1,5})\\s*(?:metres?|meters?|m)` +
  `|(?<lo>\\d{1,3})(?:\\s*(?:-|to)\\s*(?<hi>\\d{1,3}))?(?:\\s*reps?)?|(?:to\\s+)?(?<max>max(?:\\s+reps)?|failure|amrap))`;
const EACH = `(?<each>\\s*(?:each|e\\/s|per|\\/)(?:\\s*(?:side|leg|arm))?(?![a-z]))?`;
const END = `(?![a-z0-9%]|\\.\\d|\\s*(?:kgs?|kilos?|lbs?|pounds?|rir|rpe|%)(?![a-z]))`;
const SETS = new RegExp(`(?<![a-z0-9./:])(?<sets>\\d{1,2})\\s*(?:x|\\*|sets?(?:\\s*(?:of|x|,))?)\\s*${AMOUNT}${EACH}${END}`, 'gi');
const WEIGHT = /(?:@\s*|(?<![a-z])(?:at|with|w\/)\s+)?(?<![a-z0-9./x-])(\d{1,4}(?:\.\d{1,2})?)\s*(kgs?|kilos?|lbs?|pounds?)(?![a-z])(\s*(?:each(?:\s+(?:side|hand|arm|db|dumbbell))?|(?:per|\/)\s*(?:side|hand|arm|db|dumbbell)|ea)(?![a-z]))?/gi;
const REST_TIME = `(?:(\\d{1,2}):([0-5]\\d)|(\\d{1,4})\\s*${SECONDS}|(\\d{1,2}(?:\\.5)?)\\s*${MINUTES})`;
const BETWEEN = `(?:\\s*(?:between|after)\\s+(?:each\\s+|every\\s+|all\\s+)?sets?)?`;
const REST = [new RegExp(`(?<![a-z0-9])${REST_TIME}\\s*(?:of\\s+)?rest(?:s)?(?![a-z])${BETWEEN}`, 'gi'), new RegExp(`(?<![a-z])rest(?:\\s*(?:of|for|:|=))?\\s*${REST_TIME}(?![a-z0-9])${BETWEEN}`, 'gi')];
const LAST_MAX = /(?<![a-z])(?:the\s+)?last\s+set\s*(?:is\s+|goes\s+)?(?:to\s+(?:failure|max)|amrap|max)(?![a-z])/gi;
const ONE_TIME = new RegExp(`(?<![a-z0-9./:x-])(?:(?<clockM>\\d{1,2}):(?<clockS>[0-5]\\d)|(?<secs>\\d{1,4})\\s*${SECONDS}|(?<mins>\\d{1,3}(?:\\.5)?)\\s*${MINUTES}|(?<km>\\d{1,3}(?:\\.\\d{1,3})?)\\s*km)(?![a-z0-9])`, 'gi');
/** Words that mean the "name" holds more than a name, so code must not read the line. */
const NOT_A_NAME = /(?:^|[^a-z])(?:or|then|superset|instead|if|until|last|first|week|weeks|drop ?sets?|warm-?ups?|amrap|rpe|rir|tempo|rest|failure|max|heavy|light|same|sets?|reps?|each|plus|build|ramp|finisher|circuit|rounds?|emom|usual)(?![a-z])|[%@+=&]/i;

const clockS = (m: string | undefined, s: string | undefined) => Number(m) * 60 + Number(s);
function restOf(m: RegExpMatchArray): number {
  return m[1] ? clockS(m[1], m[2]) : m[3] ? Number(m[3]) : Number(m[4]) * 60;
}
const GAP = ' , ';
const isHint = (s: string) => /[a-z]/i.test(s);

/** "60s rest between sets": a line that is only a rest time. */
function onlyRest(line: string): { seconds: number; all: boolean } | null {
  for (const re of REST) {
    const m = [...line.matchAll(re)];
    if (m.length !== 1 || line.replace(m[0]![0], '').replace(/(?:for\s+)?(?:all|every|each)(?:\s+(?:exercises?|sets?))?/i, '').replace(/[\s.,:;]/g, '') !== '') continue;
    return { seconds: restOf(m[0]!), all: /between|after|all|every|each/i.test(line) };
  }
  return null;
}

type ReadLine = { name: string; spec: NoteSpec; note: string | null };

/** An exercise line with everything on it understood, or null. `known` is true for a name that may hold digits. */
export function readExerciseLine(raw: string, known: (name: string) => boolean = () => false): ReadLine | null {
  let s = tidy(raw);
  const sets = [...s.matchAll(SETS)];
  if (sets.length > 1) return null;
  const spec: NoteSpec = { sets: 1, reps: null, seconds: null, distanceM: null, weight: null, weightEach: false, eachSide: false, restS: null, lastMax: false };
  if (sets[0]) {
    const m = sets[0];
    s = s.slice(0, m.index) + GAP + s.slice(m.index + m[0].length);
    spec.sets = Number(m.groups!.sets);
    amount(spec, m.groups!);
    spec.eachSide = !!m.groups!.each;
  }
  for (const re of REST) {
    const all = [...s.matchAll(re)];
    if (all.length > 1 || (all.length === 1 && spec.restS !== null)) return null;
    if (all[0]) {
      spec.restS = restOf(all[0]);
      s = s.replace(all[0][0], GAP);
    }
  }
  if (LAST_MAX.test(s)) {
    spec.lastMax = true;
    s = s.replace(LAST_MAX, GAP);
  }
  LAST_MAX.lastIndex = 0;
  const weights = [...s.matchAll(WEIGHT)];
  if (weights.length > 1) return null;
  if (weights[0]) {
    spec.weight = { value: Number(weights[0][1]), unit: /^k/i.test(weights[0][2]!) ? 'kg' : 'lb' };
    spec.weightEach = !!weights[0][3];
    s = s.replace(weights[0][0], GAP);
  }
  if (!sets[0]) {
    const one = [...s.matchAll(ONE_TIME)];
    if (one.length !== 1 || spec.weight || spec.lastMax) return null;
    amount(spec, one[0]!.groups!);
    s = s.replace(one[0]![0], GAP);
  }
  if (!sane(spec)) return null;
  const parts = s.split(/[,;]|\s\|\s/).map((p) => peel(p, /[\s:.\-–@)]/, /[\s:.\-–@(]/)).filter((p) => p !== '');
  const [name, ...rest] = parts;
  if (!name || name.length > NAME_MAX || !isHint(name)) return null;
  if (!known(name) && (/\d/.test(name) || NOT_A_NAME.test(name))) return null;
  if (rest.length > 0 && !rest.every(isInstruction)) return null;
  return { name, spec, note: rest.length > 0 ? rest.join(', ') : null };
}

function amount(spec: NoteSpec, g: Record<string, string | undefined>) {
  if (g.clockM) spec.seconds = clockS(g.clockM, g.clockS);
  else if (g.secs) spec.seconds = Number(g.secs);
  else if (g.mins) spec.seconds = Number(g.mins) * 60;
  else if (g.km) spec.distanceM = Math.round(Number(g.km) * 1000);
  else if (g.metres) spec.distanceM = Number(g.metres);
  else if (g.max) spec.reps = 'max';
  else if (g.lo) spec.reps = { min: Number(g.lo), max: Number(g.hi ?? g.lo) };
}

/** The app's own limits (workout-args.ts), so a read line is never refused later. */
export function sane(s: NoteSpec): boolean {
  if (s.sets < 1 || s.sets > 20) return false;
  if (s.reps && s.reps !== 'max' && (s.reps.min < 1 || s.reps.max < s.reps.min)) return false;
  if (s.seconds !== null && (s.seconds < 1 || s.seconds > 86_400)) return false;
  if (s.distanceM !== null && s.distanceM < 1) return false;
  if (s.restS !== null && s.restS > 3600) return false;
  if (s.lastMax && !s.reps) return false;
  return !s.weight || (s.weight.value > 0 && s.weight.value <= (s.weight.unit === 'kg' ? 1000 : 2200));
}

/** A line with sets and reps: what turns a paste into workout notes. */
export const isSetsLine = (line: string): boolean => tidy(line).search(SETS) >= 0;
export const looksLikeNotes = (text: string): boolean => noteLines(text).filter(isSetsLine).length >= 2;

// ---------------------------------------------------------------------------------------------------------------------
// Plain instructions

const INSTRUCTION = /^(?:keep (?:the|your|a|both|shoulders?|elbows?|chest|back|core|hips?|knees?|tension|it)|focus on|squeeze|pause at|control|breathe|brace|drive (?:through|your|the)|don't (?:let|lock|bounce|swing|rush|arch|drop)|do not (?:let|lock|bounce|swing|rush|arch|drop)|avoid (?:swinging|bouncing|locking|arching)|slow(?:ly)? (?:on|down|and|lower|eccentric)|slow$|full range|full rom|chest up|elbows (?:in|tucked|down|high)|shoulders (?:down|back)|take your time|no (?:swinging|bouncing|momentum)|stay (?:tight|upright|tall))(?![a-z])/i;
/** About the client, not to them: a coach's private remark must never reach the client as a note. */
const PRIVATE = /(?<![a-z])(?:he|she|they|him|her|his|hers|their|them|client|eye|injur\w*|pain\w*|hurt\w*|surgery|pregnan\w*|diabet\w*|medic\w*|doctor|weight loss|overweight|lazy|ask|tell|check|remind|call|pay\w*|invoice|private|secret)(?![a-z])/i;

/** Code is sure this is an instruction for the client: it starts like one, has no numbers and says nothing about a person. */
export function isInstruction(line: string): boolean {
  const s = tidy(line).replace(/^(?:notes?|cues?)\s*:\s*/i, '');
  return s.length <= NOTE_CHARS_MAX && INSTRUCTION.test(s) && !/\d/.test(s) && !PRIVATE.test(s);
}

// ---------------------------------------------------------------------------------------------------------------------
// Headings

// Only the start of the line; `afterHeading` reads what follows.
const WEEK = /^weeks?\s*(\d{1,2})(?:\s*(?:-|to)\s*(\d{1,2}))?(?![a-z0-9])/i;
const DAY = /^(day|session|workout)\s*(\d{1,2}|[a-g])(?![a-z0-9])/i;
const WEEKDAY = /^(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:s|nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)(?![a-z])/i;
const afterHeading = (line: string, m: RegExpExecArray) => line.slice(m[0].length).trimStart().replace(/^[:.\-)]+/, '').trimStart();
const SPLIT_WORD = '(?:push|pull|legs?|upper(?: body)?|lower(?: body)?|full body|chest|back|shoulders?|arms?|biceps|triceps|glutes?|hamstrings?|quads?|core|abs|cardio|conditioning|strength|recovery|mobility)';
const SPLIT = new RegExp(`^(?:optional\\s+)?${SPLIT_WORD}(?:\\s*(?:&|and|\\+|/|,)\\s*${SPLIT_WORD})*(?:\\s+(?:day|workout|session))?(?:\\s+[a-d1-9])?(?:\\s*\\(optional\\))?$`, 'i');
const SECTION = /^(?:warm-? ?up|cool-? ?down|main(?: lifts?| work)?|strength|accessor(?:y|ies)(?: work)?|finisher|conditioning|cardio|core|abs|mobility|stretch(?:es|ing)?)$/i;
const TITLE = /(?:^|\s)(?:day|workout|session|program|programme|plan|block|split)$/i;
const PROGRAM = /^(?:\d{1,2}[- ]?(?:week|day)s?\s+)?(?:[a-z'&/ -]{0,50}\s)?(?:program|programme|plan|block|split)$/i;
const CLIENT = /^(?:client|for|name|athlete)(?=.)/i;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const heading = (s: string) => peel(peel(s, null, /[\s:.\-–]/), /["(]/, /[")]/).trim();
const weekdayOf = (word: string) => WEEKDAY_WORDS.findIndex((w) => w.startsWith(word.toLowerCase().slice(0, 3)));

/** "Push (on Monday)" without its first weekday. */
function withoutWeekday(s: string): string {
  const m = /sunday|monday|tuesday|wednesday|thursday|friday|saturday/i.exec(s);
  if (!m) return s;
  const before = s.slice(0, m.index);
  const start = before.trimEnd();
  const on = start !== before && /on$/i.test(start) ? start.slice(0, -2) : before;
  return `${peelEnd(on, /\($/)} ${afterWord(s.slice(m.index + m[0].length))}`;
}

/** A heading without the client's name in it ("Push day for Jordan"): a workout's name is saved and shown to clients. */
function titleOf(text: string, clients: readonly NamedClient[]): { title: string | null; optional: boolean } {
  const optional = /(?<![a-z])optional(?![a-z])/i.test(text);
  let s = heading(text);
  if (clientsSaid(s, clients).length > 0) {
    // "Push day (for Jordan)": the word or sign before the name goes with it, and a bracket right after it.
    const around = withoutClientNames(s, clients, '\uE002').replace(/\uE002's/g, '\uE002').split('\uE002');
    s = around
      .map((part, i) => (i > 0 && part.startsWith(')') ? part.slice(1) : part))
      .map((part, i) => (i < around.length - 1 ? peelEnd(part, /(?:[-,:(]|for|with|client)$/i) : part))
      .join(' ');
  }
  const parts = s.split(/(?<![a-z])optional(?![a-z])/i);
  s = parts
    .map((part, i) => (i > 0 ? afterWord(part) : part))
    .map((part, i) => (i < parts.length - 1 ? peelEnd(part, /\($/) : part))
    .join(' ');
  s = heading(s.replace(/\s+/g, ' '));
  return { title: s ? capital(s).slice(0, NAME_MAX) : null, optional };
}

// ---------------------------------------------------------------------------------------------------------------------
// The whole paste

export function readNotes(text: string, clients: readonly NamedClient[] = [], known?: (name: string) => boolean): NotesRead {
  const lines = noteLines(text);
  let ids = 0;
  const id = () => `n${++ids}`;
  const blank = (day: string | null = null): NoteWorkout => ({ id: id(), day, title: null, weekday: null, optional: false, rows: [], notes: [], left: [] });
  const weeks: NoteWeek[] = [{ label: null, workouts: [] }];
  const numbered = lines.some((l) => !isSetsLine(l) && (DAY.test(tidy(l)) || WEEKDAY.test(tidy(l))));
  /** Lines before the first week or day: they go with each week's first workout. */
  const before = blank();
  let w: NoteWorkout = before;
  let section: string | null = null;
  let rest: number | null = null;
  const open = (next: NoteWorkout) => {
    w = next;
    section = null;
    rest = null;
    weeks.at(-1)!.workouts.push(next);
  };
  const empty = (x: NoteWorkout) => x.rows.length === 0 && x.left.length === 0 && x.notes.length === 0;

  const exercise = (raw: string, line: string): boolean => {
    const mark = /^([a-h])(\d)[.):]?\s+(?=\S)/i.exec(tidy(line));
    const read = readExerciseLine(mark ? tidy(line).slice(mark[0].length) : line, known);
    if (!read) return false;
    if (w.rows.length >= ROWS_MAX) w.left.push({ id: id(), text: raw, why: 'limit' });
    else {
      if (read.spec.restS === null && rest !== null) read.spec.restS = rest;
      w.rows.push({ id: id(), said: [raw], name: read.name, spec: read.spec, section, superset: mark ? mark[1]!.toUpperCase() : null, note: read.note && capital(read.note), warmup: false, ai: false });
    }
    return true;
  };

  for (const raw of lines) {
    const line = tidy(raw);
    const head = heading(line);
    const sets = isSetsLine(line);
    const week = sets ? null : WEEK.exec(line);
    if (week) {
      weeks.push({ label: week[2] ? `Weeks ${week[1]}–${week[2]}` : `Week ${week[1]}`, workouts: [] });
      // Until a day says otherwise, what follows is the week's one workout.
      const only = blank();
      w = only;
      section = null;
      rest = null;
      weeks.at(-1)!.workouts.push(only);
      continue;
    }
    const day = DAY.exec(line);
    const weekday = day ? null : WEEKDAY.exec(line);
    if ((day || weekday) && !(sets && weekday && !/^[a-z]+\s*[:.\-)]/i.test(line))) {
      const label = day ? `${capital(day[1]!.toLowerCase())} ${day[2]!.toUpperCase()}` : null;
      let tail = afterHeading(line, (day ?? weekday)!);
      const next = blank(label);
      if (weekday) next.weekday = weekdayOf(weekday[1]!);
      else {
        const named = /(?<![a-z])(sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?![a-z])/i.exec(tail);
        if (named && !isSetsLine(tail)) {
          next.weekday = weekdayOf(named[1]!);
          tail = withoutWeekday(tail);
        }
      }
      const last = weeks.at(-1)!.workouts.at(-1);
      if (last && last.day === null && last.weekday === null && last.title === null && empty(last)) weeks.at(-1)!.workouts.pop();
      open(next);
      if (!tail.trim()) continue;
      if (isSetsLine(tail)) {
        // "Monday: Bench 4x8": the heading and its first exercise on one line.
        if (!exercise(raw, tail)) w.left.push({ id: id(), text: raw, why: 'unread' });
        continue;
      }
      const t = titleOf(tail, clients);
      next.title = t.title && /^(?:rest|off)(?: day)?$/i.test(t.title) ? null : t.title;
      next.optional = t.optional;
      continue;
    }
    if (exercise(raw, line)) continue;
    if (sets) {
      w.left.push({ id: id(), text: raw, why: 'unread' });
      continue;
    }
    const justRest = onlyRest(line);
    if (justRest && (justRest.all || w.rows.length === 0)) {
      rest = justRest.seconds;
      for (const r of w.rows) if (r.section === section) r.spec.restS ??= rest;
      continue;
    }
    if (isInstruction(line)) {
      w.notes.push(capital(line.replace(/^(?:notes?|cues?)\s*:\s*/i, '')));
      continue;
    }
    const who = clientsSaid(line, clients);
    if (who.length > 0) {
      // A line that only says who it is for.
      const named = line.replace(CLIENT, '');
      if (!/[a-z]/i.test(withoutClientNames(named, clients, ' ').replace(/'s\b|\b(?:for|client|name|notes?)\b/gi, ''))) continue;
    }
    const t = titleOf(line, clients);
    const bare = t.title ?? '';
    if (numbered ? SECTION.test(head) || (w !== before && SPLIT.test(head)) : SECTION.test(head) && !SPLIT.test(head)) {
      section = capital(head);
      continue;
    }
    if (PROGRAM.test(bare) && w.rows.length === 0 && (numbered || w === before)) {
      if (!numbered && !w.title && bare.includes(' ')) w.title = bare;
      continue;
    }
    if (SPLIT.test(bare) || (TITLE.test(bare) && bare.length <= 60 && !/\d/.test(bare))) {
      if (w !== before && w.title === null && empty(w)) Object.assign(w, { title: bare, optional: t.optional });
      else if (w === before && numbered) before.title = bare;
      else {
        const next = blank();
        Object.assign(next, { title: bare, optional: t.optional });
        open(next);
      }
      continue;
    }
    w.left.push({ id: id(), text: raw, why: 'unread' });
  }

  const real = weeks.filter((x) => x.workouts.some((y) => !empty(y)));
  if (real.length === 0) real.push({ label: null, workouts: [] });
  const out = real.map((x, i): NoteWeek => {
    const workouts = x.workouts.filter((y) => !empty(y));
    const copy = i === 0 ? before : { ...before, rows: before.rows.map((r) => ({ ...r, id: id(), spec: { ...r.spec } })), left: before.left.map((l) => ({ ...l, id: id() })) };
    if (before.rows.length > 0 && workouts.length > 0 && i === 0) workouts.unshift(copy);
    else if (!empty(before) && workouts.length > 0) {
      const f = workouts[0]!;
      workouts[0] = { ...f, rows: [...copy.rows, ...f.rows].slice(0, ROWS_MAX), notes: [...copy.notes, ...f.notes], left: [...copy.left, ...f.left] };
    } else if (!empty(before)) workouts.push(copy);
    return { label: x.label, workouts: workouts.map(paired) };
  });
  return { lines: lines.length, weeks: out };
}

/** A1 / A2 rows are a superset when there are two or more of them with the same number of sets; else each stands alone. */
function paired(w: NoteWorkout): NoteWorkout {
  const ok = new Set<string>();
  for (const letter of new Set(w.rows.map((r) => r.superset))) {
    const rows = w.rows.filter((r) => r.superset === letter);
    if (letter && rows.length > 1 && rows.length <= 10 && new Set(rows.map((r) => r.spec.sets)).size === 1 && new Set(rows.map((r) => normalizeSearchText(r.name))).size === rows.length) ok.add(letter);
  }
  return { ...w, rows: w.rows.map((r) => (r.superset && !ok.has(r.superset) ? { ...r, superset: null } : r)) };
}

/** "Push", "Day 2", "Monday" or "Workout": the draft's name. */
export const noteWorkoutName = (w: NoteWorkout): string => w.title ?? w.day ?? (w.weekday === null ? 'Workout' : `${capital(WEEKDAY_WORDS[w.weekday]!)} workout`);
/** "Day 1 · Push": how the notes call it. */
export const noteWorkoutLabel = (w: NoteWorkout): string => [w.day ?? (w.weekday === null ? null : capital(WEEKDAY_WORDS[w.weekday]!)), w.title].filter(Boolean).join(' · ') || 'Workout';
