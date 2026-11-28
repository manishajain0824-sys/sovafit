import type { ErrorCode } from '@caltracker/shared';

/** "Someone else" with a typed Name field. */
export const WHO_SOMEONE = 'new';
/** "New person: “…”": whatever is in the client search box right now. */
export const WHO_TYPED = 'typed';

const clean = (s: string) => s.trim().replace(/\s+/g, ' ');

/**
 * Who "Fill in myself" starts the form for (board QN9): the fixed client (from a client's Forms tab), a client picked
 * in the list, "Someone else" with the Name field, or "New person: “…”" with the search text. Each choice keeps its own
 * state, so typing in one never switches the choice (or the fields shown) to the other.
 */
export function fillInTarget(input: { fixedClientId?: string | undefined; who: string | null; personName: string; typed: string }):
  | { ok: true; target: { clientId: string } | { personName: string } }
  | { ok: false; code: ErrorCode } {
  if (input.fixedClientId) return { ok: true, target: { clientId: input.fixedClientId } };
  if (input.who === WHO_SOMEONE) {
    const name = clean(input.personName);
    return name ? { ok: true, target: { personName: name } } : { ok: false, code: 'form_person_name' };
  }
  if (input.who === WHO_TYPED) {
    const name = clean(input.typed);
    return name ? { ok: true, target: { personName: name } } : { ok: false, code: 'form_pick_person' };
  }
  return input.who ? { ok: true, target: { clientId: input.who } } : { ok: false, code: 'form_pick_person' };
}
