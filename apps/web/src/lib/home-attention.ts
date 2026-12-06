import { INITIAL_GRACE_DAYS, SLOT_LABELS, diffDays, flagChangeNotice, formatPlainDayMonthInYear, formatWeekdayWord, personNameKey } from '@caltracker/shared';
import type { AssessmentSlot, AssessmentStatus, AttentionGroup, AttentionReason, ClientFlag, FlagChange, IsoDate } from '@caltracker/shared';

/**
 * Home's "Needs attention" as one list: every client once, with their most urgent reason first. The reasons come from
 * the shared daily check (`checkClients` then `attentionGroups`) plus "body scan due"; nothing here re-derives them.
 */

/** A daily-check problem (new bests are a celebration, never a problem), or a body scan 30+ days ago. */
export type HomeReason =
  | Exclude<AttentionReason, { kind: 'new_bests' }>
  | { kind: 'scan_due'; lastScanOn: IsoDate | null }
  /** The client sent a form the coach hasn't opened yet (board QN8). */
  | { kind: 'form_submitted'; formId: string; name: string; flagCount: number }
  /** A client joined INITIAL_GRACE_DAYS+ days ago and has no Initial yet (AS6). */
  | { kind: 'initial_not_done'; joinedOn: IsoDate }
  /** Retest 1 is due (28 days after the Initial, AS6). */
  | { kind: 'retest_due'; slot: AssessmentSlot; initialOn: IsoDate }
  /** A client whose name matches an in-person assessment not linked yet (AS6). */
  | { kind: 'in_person_unlinked'; assessmentId: string; count: number }
  /** The client added, changed or healed an injury in the iPhone app, and the coach hasn't looked yet. */
  | { kind: 'flag_changed'; notice: string; clientNote: string };
export type HomeReasonKind = HomeReason['kind'];

/** Most urgent first: a form to review (it may hold a health flag), misses, then plans running out, quiet, scans. */
export const REASON_RANK: readonly HomeReasonKind[] = [
  'form_submitted',
  'flag_changed',
  // Assessments (AS6): what to run next, then an in-person one to link.
  'initial_not_done',
  'retest_due',
  'missed_in_a_row',
  'missed',
  'program_ending',
  'in_person_unlinked',
  'nothing_planned',
  'quiet',
  'scan_due',
];

/** A client's change to a flag the coach hasn't seen (lib/flag-changes.ts), newest first. */
export type FlagChangeToSee = {
  clientId: string;
  firstName: string;
  flag: Pick<ClientFlag, 'region' | 'side' | 'type'>;
  change: FlagChange;
  clientNote: string;
};

export type AttentionEntry = { clientId: string; reasons: HomeReason[] };

/** The filter chips. "Nothing planned" and "quiet" only show under All. */
// 'forms' (forms returned to review) is a chip on the redesigned Home only (lib/home-v2); today's Home doesn't list it.
export type AttentionFilter = 'all' | 'assessments' | 'missed' | 'plan' | 'scan' | 'forms';
export const FILTER_LABEL: Record<AttentionFilter, string> = { all: 'All', assessments: 'Assessments', missed: 'Missed', plan: 'Plan ending', scan: 'Scan due', forms: 'Forms' };

export function filterOf(kind: HomeReasonKind): Exclude<AttentionFilter, 'all'> | null {
  switch (kind) {
    case 'missed_in_a_row':
    case 'missed':
      return 'missed';
    case 'program_ending':
      return 'plan';
    case 'scan_due':
      return 'scan';
    case 'initial_not_done':
    case 'retest_due':
    case 'in_person_unlinked':
      return 'assessments';
    case 'form_submitted':
      return 'forms';
    case 'nothing_planned':
    case 'quiet':
    case 'flag_changed':
      return null;
  }
}

/**
 * One entry per client, most urgent client first. `groups` is `attentionGroups(checkClients(...))`: already in reason
 * order and, within a reason, most pressing first, so a client's place is where their most urgent reason puts them.
 * `scansDue` (oldest scan first) adds a scan reason; clients listed only for a scan come last. A client training right
 * now (`trainingIds`) is never "quiet": they are working out as the coach looks.
 */
export function attentionEntries(
  groups: readonly AttentionGroup[],
  scansDue: ReadonlyArray<{ clientId: string; lastScanOn: IsoDate | null }>,
  trainingIds: ReadonlySet<string> = new Set(),
  formsToReview: ReadonlyArray<{ id: string; clientId: string; name: string; flagCount: number }> = [],
  assessments: ReadonlyArray<{ clientId: string; reason: HomeReason }> = [],
  flagChanges: readonly FlagChangeToSee[] = [],
): AttentionEntry[] {
  const byClient = new Map<string, HomeReason[]>();
  const add = (clientId: string, reason: HomeReason) => {
    const list = byClient.get(clientId);
    if (list) list.push(reason);
    else byClient.set(clientId, [reason]);
  };
  const rank = (k: HomeReasonKind) => REASON_RANK.indexOf(k);
  const ordered = [...groups].sort((a, b) => rank(a.kind as HomeReasonKind) - rank(b.kind as HomeReasonKind));
  for (const g of ordered) {
    for (const item of g.items) {
      if (item.reason.kind === 'new_bests') continue;
      if (item.reason.kind === 'quiet' && trainingIds.has(item.clientId)) continue;
      add(item.clientId, item.reason);
    }
  }
  for (const s of scansDue) add(s.clientId, { kind: 'scan_due', lastScanOn: s.lastScanOn });
  // Newest first; one row per client, so a client's newest unread form is the one shown.
  for (const f of formsToReview) {
    if (byClient.get(f.clientId)?.some((r) => r.kind === 'form_submitted')) continue;
    add(f.clientId, { kind: 'form_submitted', formId: f.id, name: f.name, flagCount: f.flagCount });
  }
  for (const a of assessments) add(a.clientId, a.reason);
  // Newest first; one row per client (their newest change), like forms.
  for (const f of flagChanges) {
    if (byClient.get(f.clientId)?.some((r) => r.kind === 'flag_changed')) continue;
    add(f.clientId, { kind: 'flag_changed', notice: flagChangeNotice(f.firstName, f.flag, f.change), clientNote: f.clientNote.trim() });
  }
  // A client's place is where their most urgent reason puts them (stable: within a reason, the order above).
  const top = (e: [string, HomeReason[]]) => Math.min(...e[1].map((r) => rank(r.kind)));
  return [...byClient]
    .sort((a, b) => top(a) - top(b))
    .map(([clientId, reasons]) => ({ clientId, reasons: reasons.sort((a, b) => rank(a.kind) - rank(b.kind)) }));
}

/** How many clients each chip lists. A client counts under every chip one of their reasons belongs to. */
export function attentionCounts(entries: readonly AttentionEntry[]): Record<AttentionFilter, number> {
  const counts: Record<AttentionFilter, number> = { all: entries.length, assessments: 0, missed: 0, plan: 0, scan: 0, forms: 0 };
  for (const e of entries) {
    const filters = new Set(e.reasons.map((r) => filterOf(r.kind)));
    for (const f of filters) if (f) counts[f] += 1;
  }
  return counts;
}

export type AttentionRow = { clientId: string; reason: HomeReason; more: number };

/** The rows a chip shows: the client's most urgent reason (of that chip's kind, when filtered) and how many more. */
export function attentionRows(entries: readonly AttentionEntry[], filter: AttentionFilter): AttentionRow[] {
  return entries.flatMap((e) => {
    const reason = filter === 'all' ? e.reasons[0] : e.reasons.find((r) => filterOf(r.kind) === filter);
    return reason ? [{ clientId: e.clientId, reason, more: e.reasons.length - 1 }] : [];
  });
}

/** "today", "yesterday", "tomorrow", "Thursday", or "last/next Thursday" a week away. */
export const dayWord = formatWeekdayWord;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The plain-language line under the client's name. */
export function reasonLine(r: HomeReason, today: IsoDate): string {
  switch (r.kind) {
    case 'missed_in_a_row':
      return `Missed ${r.count} workouts in a row`;
    case 'missed':
      return r.count === 1 ? `Missed ${dayWord(r.lastMissedOn, today)}` : `Missed ${r.count} workouts in the last 7 days`;
    case 'program_ending':
      return `Program ends ${dayWord(r.endDate, today)} · nothing after`;
    case 'nothing_planned':
      return 'Nothing planned in the next 7 days';
    case 'quiet':
      return `No workout in ${r.days}${r.atLeast ? '+' : ''} days`;
    case 'scan_due':
      return r.lastScanOn === null ? 'No body scan yet' : `Last body scan ${plural(diffDays(r.lastScanOn, today), 'day', 'days')} ago`;
    case 'form_submitted':
      return `Sent “${r.name}”`;
    case 'initial_not_done': {
      const ago = diffDays(r.joinedOn, today);
      return `Initial not done · joined ${ago <= 0 ? 'today' : `${plural(ago, 'day', 'days')} ago`}`;
    }
    case 'retest_due':
      return `${SLOT_LABELS[r.slot]} due · Initial ${formatPlainDayMonthInYear(r.initialOn, today)}`;
    case 'in_person_unlinked':
      return `Joined · ${plural(r.count, 'in-person assessment', 'in-person assessments')} not linked`;
    case 'flag_changed':
      return r.notice;
  }
}

/** The assessment reasons carry the clipboard icon (AS6 note 2: icon plus words, never colour alone). */
export const isAssessmentReason = (r: HomeReason): boolean => filterOf(r.kind) === 'assessments';

/**
 * "Initial not done" is a new client's reminder: listed from INITIAL_GRACE_DAYS to this many days after joining, so a
 * roster of long-standing clients without assessments doesn't fill Needs attention (they show on Assessments › Clients).
 */
export const INITIAL_LISTED_DAYS = 14;

/**
 * Home's assessment reasons (AS6) for current clients: "Initial not done" once they have had INITIAL_GRACE_DAYS to get
 * one, "Retest 1 due", and "in-person assessment not linked" when a finished one is saved under their name (then the
 * fix is to link it, so "Initial not done" isn't listed too).
 */
export function assessmentReasons(
  clients: ReadonlyArray<{ id: string; name: string; joinedOn: IsoDate | null; status: AssessmentStatus }>,
  unlinked: ReadonlyArray<{ id: string; personName: string; status: 'draft' | 'done' }>,
  today: IsoDate,
): { clientId: string; reason: HomeReason }[] {
  const saved = new Map<string, string[]>();
  for (const a of unlinked) {
    if (a.status !== 'done') continue;
    const k = personNameKey(a.personName);
    saved.set(k, [...(saved.get(k) ?? []), a.id]);
  }
  const out: { clientId: string; reason: HomeReason }[] = [];
  for (const c of clients) {
    const mine = saved.get(personNameKey(c.name)) ?? [];
    if (mine.length > 0) out.push({ clientId: c.id, reason: { kind: 'in_person_unlinked', assessmentId: mine[0]!, count: mine.length } });
    else if (c.status.kind === 'initial_not_done' && c.joinedOn && diffDays(c.joinedOn, today) >= INITIAL_GRACE_DAYS && diffDays(c.joinedOn, today) <= INITIAL_LISTED_DAYS) {
      out.push({ clientId: c.id, reason: { kind: 'initial_not_done', joinedOn: c.joinedOn } });
    }
    if (c.status.kind === 'due') out.push({ clientId: c.id, reason: { kind: 'retest_due', slot: c.status.slot, initialOn: c.status.initialOn } });
  }
  return out;
}

/** The second line of a submitted form: "2 to follow up" (flagged Yes answers), or null. */
export function reasonFlagLine(r: HomeReason): string | null {
  if (r.kind === 'flag_changed') return r.clientNote ? `“${r.clientNote}”` : null;
  return r.kind === 'form_submitted' && r.flagCount > 0 ? `${r.flagCount} to follow up` : null;
}

/** True for the reasons shown in the warning colour (a missed workout); the rest are reminders. */
export const isUrgent = (r: HomeReason): boolean => r.kind === 'missed' || r.kind === 'missed_in_a_row';

export type FixAction = { label: string; href: string; ariaLabel: string };

/** The one button that fixes it: Message a client who missed or went quiet, Assign when the plan runs out, Add scan. */
export function fixFor(r: HomeReason, clientId: string, name: string): FixAction {
  switch (r.kind) {
    case 'missed_in_a_row':
    case 'missed':
    case 'quiet':
      return { label: 'Message', href: `/messages/${clientId}`, ariaLabel: `Message ${name}` };
    case 'program_ending':
    case 'nothing_planned':
      return { label: 'Assign', href: `/clients/${clientId}/training`, ariaLabel: `Assign to ${name}` };
    case 'scan_due':
      return { label: 'Add scan', href: `/clients/${clientId}/metrics?scan=1`, ariaLabel: `Add scan for ${name}` };
    case 'form_submitted':
      return { label: 'Review', href: `/clients/${clientId}/forms/${r.formId}`, ariaLabel: `Review ${name}'s ${r.name}` };
    // The client's Limitations & injuries tab, with the start pop-up open (?start=1): the same flow as AS4.
    case 'initial_not_done':
      return { label: 'Start Initial', href: `/clients/${clientId}/limitations?start=1`, ariaLabel: `Start Initial for ${name}` };
    case 'retest_due':
      return { label: `Start ${SLOT_LABELS[r.slot]}`, href: `/clients/${clientId}/limitations?start=1`, ariaLabel: `Start ${SLOT_LABELS[r.slot]} for ${name}` };
    case 'in_person_unlinked':
      return { label: 'Add', href: `/assessments/in-person?add=${r.assessmentId}`, ariaLabel: `Add the in-person assessment to ${name}` };
    case 'flag_changed':
      return { label: 'View', href: `/clients/${clientId}/limitations`, ariaLabel: `View ${name}'s injuries and limitations` };
  }
}
