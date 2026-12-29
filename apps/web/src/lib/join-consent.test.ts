import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_AGREEMENT_VERSIONS, stillToAgree, type AgreementKind } from '@caltracker/shared';
import { SET_PASSWORD_TEXTS, SIGNUP_TEXTS, shownValue } from './agreement-texts';

const reported = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/server', () => ({ reportServerError: reported }));
import { asksOnSetPassword, joinConsentOn, recordSignupAgreement, saveSetPasswordAgreement, setPasswordSource } from './join-consent';

type Answer = { data?: unknown; error?: { message: string } | null };
type Tables = { app_config?: Answer; workspace_members?: Answer; user_agreements?: Answer; coach_security?: Answer };
const V = CURRENT_AGREEMENT_VERSIONS;
const row = (kind: AgreementKind, version = V[kind]) => ({ kind, version });

/** A database client that answers each table once set, and each save in turn. */
function fakeDb(tables: Tables, saves: (Answer | Error)[] = [{ error: null }]) {
  const rpc: { name: string; args: unknown }[] = [];
  const chain = (answer: Answer) => {
    const result = { data: null, error: null, ...answer };
    const c: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok) };
    for (const m of ['select', 'limit', 'abortSignal', 'maybeSingle', 'eq', 'in']) c[m] = () => c;
    return c;
  };
  const db = {
    from: (table: keyof Tables) => chain(tables[table] ?? { error: { message: `unexpected ${table}` } }),
    rpc: (name: string, args: unknown) => {
      rpc.push({ name, args });
      const next = saves[Math.min(rpc.length, saves.length) - 1]!;
      return { abortSignal: () => (next instanceof Error ? Promise.reject(next) : Promise.resolve({ data: null, error: null, ...next })) };
    },
  } as unknown as Parameters<typeof joinConsentOn>[0];
  return { db, rpc };
}
const ON = { data: { join_consent_enabled: true } };
const OFF = { data: { join_consent_enabled: false } };
const COACH = { data: [{ workspace_id: 'ws' }] };
const NOBODY = { data: [] };
const NONE = { data: [] };
const boom = { error: { message: 'boom' } };

let logged: string[] = [];
beforeEach(() => {
  logged = [];
  reported.mockClear();
  vi.spyOn(console, 'error').mockImplementation((m: string) => void logged.push(m));
});

describe('the switch', () => {
  it('is on only when the database says so; unreadable or missing is off', async () => {
    expect(await joinConsentOn(fakeDb({ app_config: ON }).db)).toBe(true);
    expect(await joinConsentOn(fakeDb({ app_config: OFF }).db)).toBe(false);
    expect(await joinConsentOn(fakeDb({ app_config: { data: null } }).db)).toBe(false);
    expect(await joinConsentOn(fakeDb({ app_config: boom }).db)).toBe(false);
  });
});

describe('asksOnSetPassword', () => {
  const asks = (t: Tables, texts?: readonly AgreementKind[]) => asksOnSetPassword(fakeDb({ app_config: ON, workspace_members: COACH, user_agreements: NONE, ...t }).db, 'u', texts);

  it('asks a coach with nothing recorded, only while the switch is on', async () => {
    expect(await asks({})).toBe(true);
    expect(await asks({ app_config: OFF })).toBe(false);
  });
  it('does not ask a coach who agreed to today’s versions; an older version is asked again', async () => {
    expect(await asks({ user_agreements: { data: [row('terms'), row('privacy')] } })).toBe(false);
    expect(await asks({ user_agreements: { data: [row('terms', 'old'), row('privacy', 'old')] } })).toBe(true);
    expect(await asks({ user_agreements: { data: [row('terms')] } })).toBe(true);
  });
  it('a missing refunds row counts once refunds is on the page’s list', async () => {
    const saved = { user_agreements: { data: [row('terms'), row('privacy')] } };
    expect(await asks(saved, ['terms', 'privacy', 'refunds'])).toBe(true);
    expect(await asks({ user_agreements: { data: [row('terms'), row('privacy'), row('refunds')] } }, ['terms', 'privacy', 'refunds'])).toBe(false);
  });
  it('never asks a client (no owner or staff membership)', async () => {
    expect(await asks({ workspace_members: NOBODY })).toBe(false);
  });
  it('does not ask when it can’t tell', async () => {
    expect(await asks({ workspace_members: boom })).toBe(false);
    expect(await asks({ user_agreements: boom })).toBe(false);
  });
});

describe('saveSetPasswordAgreement', () => {
  const ready: Tables = { app_config: ON, workspace_members: COACH, user_agreements: NONE };
  const shown = shownValue(SET_PASSWORD_TEXTS);

  it('saves an existing coach as existing_coach', async () => {
    const { db, rpc } = fakeDb(ready);
    await saveSetPasswordAgreement(db, 'u', shown, 'existing_coach');
    expect(rpc).toMatchObject([{ args: { p_source: 'existing_coach' } }]);
  });
  it('saves exactly the texts on the page, as coach_invite', async () => {
    const { db, rpc } = fakeDb(ready);
    await saveSetPasswordAgreement(db, 'u', shown, 'coach_invite');
    expect(rpc).toEqual([{ name: 'save_my_agreements', args: { p_agreements: { terms: V.terms, privacy: V.privacy }, p_source: 'coach_invite' } }]);
  });
  it.each([
    ['the page showed no sentence', ready, null],
    ['the page showed an older text', ready, JSON.stringify({ terms: 'old', privacy: 'old' })],
    ['the switch is off', { ...ready, app_config: OFF }, shown],
    ['the person is a client', { ...ready, workspace_members: NOBODY }, shown],
    ['it is already recorded', { ...ready, user_agreements: { data: [row('terms'), row('privacy')] } }, shown],
  ])('saves nothing when %s', async (_n, tables, value) => {
    const { db, rpc } = fakeDb(tables);
    await saveSetPasswordAgreement(db, 'u', value, 'coach_invite');
    expect(rpc).toEqual([]);
  });
  it('tries once more, then lets the coach go on, and names nobody in the log', async () => {
    const once = fakeDb(ready, [boom, { error: null }]);
    await saveSetPasswordAgreement(once.db, 'person-1', shown, 'coach_invite');
    expect(once.rpc).toHaveLength(2);
    const never = fakeDb(ready, [boom, new Error('network')]);
    await expect(saveSetPasswordAgreement(never.db, 'person-1', shown, 'coach_invite')).resolves.toBeUndefined();
    expect(never.rpc).toHaveLength(2);
    expect(logged.length).toBeGreaterThan(0);
    expect(logged.join()).not.toContain('person-1');
  });
});

describe('setPasswordSource', () => {
  const source = (coach_security: Answer, invitedAt: string | undefined) => setPasswordSource(fakeDb({ coach_security }).db, 'u', invitedAt);
  const INVITED = '2026-12-25T10:00:00Z';

  it('a coach we invited, who never set a password or two-step here, is new', async () => {
    expect(await source({ data: null }, INVITED)).toBe('coach_invite');
  });
  it('everyone else already had an account, also when we can’t tell', async () => {
    expect(await source({ data: { user_id: 'u' } }, INVITED)).toBe('existing_coach');
    // They signed up themselves: never invited.
    expect(await source({ data: null }, undefined)).toBe('existing_coach');
    expect(await source(boom, INVITED)).toBe('existing_coach');
  });
});

describe('recordSignupAgreement', () => {
  const shown = shownValue(SIGNUP_TEXTS);
  const note = (o: Record<string, unknown>) => JSON.stringify({ terms: V.terms, privacy: V.privacy, refunds: V.refunds, ...o });
  const unknownVersion = { error: { message: 'Unknown text or version.', code: '22023', hint: 'unknown_version' } };

  it('an older version is saved as shown, never as today’s, and the coach still counts as not asked', async () => {
    const old = { terms: 'old-1', privacy: 'old-1', refunds: 'old-1' };
    const { db, rpc } = fakeDb({ app_config: ON });
    expect(await recordSignupAgreement(db, 'u', JSON.stringify(old))).toBe(true);
    expect(rpc).toMatchObject([{ args: { p_agreements: old } }]);
    const saved = Object.entries(old).map(([kind, version]) => ({ kind, version }));
    expect(stillToAgree(saved, SIGNUP_TEXTS)).toEqual(['terms', 'privacy', 'refunds']);
  });
  it.each([
    ['missing', null],
    ['not a note', 'hello'],
    ['null', 'null'],
    ['a list', '["terms","privacy","refunds"]'],
    ['short of a text', JSON.stringify({ terms: V.terms, privacy: V.privacy })],
    ['naming one text too many', note({ health_data: V.health_data })],
    ['without a version', note({ refunds: '' })],
    ['with something else as a version', note({ refunds: { a: 1 } })],
    ['a file', new File(['x'], 'x')],
  ])('a note that is %s: nothing saved, one log line and one report, and the sign-up goes on', async (_n, value) => {
    const { db, rpc } = fakeDb({ app_config: ON });
    expect(await recordSignupAgreement(db, 'person-1', value)).toBe(true);
    expect(rpc).toEqual([]);
    expect(logged).toHaveLength(1);
    expect(logged[0]).not.toContain('person-1');
    expect(reported.mock.calls).toEqual([[{ code: 'signup_agreement_no_note', where: 'action:marketing/signup' }]]);
  });
  it('a version the database doesn’t know: not tried again, one log line and one report, and the sign-up goes on', async () => {
    const { db, rpc } = fakeDb({ app_config: ON }, [unknownVersion]);
    expect(await recordSignupAgreement(db, 'person-1', note({ terms: 'made-up' }))).toBe(true);
    expect(rpc).toHaveLength(1);
    expect(logged).toHaveLength(1);
    expect(logged[0]).not.toContain('person-1');
    expect(reported.mock.calls).toEqual([[{ code: 'signup_agreement_unknown_version', where: 'action:marketing/signup' }]]);
  });
  it('any other refusal undoes the sign-up, also one with the same code', async () => {
    const { db, rpc } = fakeDb({ app_config: ON }, [{ error: { message: 'x', code: '22023', hint: 'no_account' } as { message: string } }]);
    expect(await recordSignupAgreement(db, 'u', shown)).toBe(false);
    expect(rpc).toHaveLength(2);
  });
  it('saves the three texts of the sign-up form, as coach_signup', async () => {
    const { db, rpc } = fakeDb({ app_config: ON });
    expect(await recordSignupAgreement(db, 'u', shown)).toBe(true);
    expect(rpc).toEqual([
      { name: 'record_agreements_for', args: { p_user_id: 'u', p_agreements: { terms: V.terms, privacy: V.privacy, refunds: V.refunds }, p_source: 'coach_signup' } },
    ]);
    expect(SIGNUP_TEXTS).toEqual(['terms', 'privacy', 'refunds']);
  });
  it('off or unreadable: saves nothing and sign-up goes on', async () => {
    for (const app_config of [OFF, boom]) {
      const { db, rpc } = fakeDb({ app_config });
      expect(await recordSignupAgreement(db, 'u', shown)).toBe(true);
      expect(rpc).toEqual([]);
    }
    expect(reported).not.toHaveBeenCalled();
  });
  it('tries once more before giving up', async () => {
    expect(await recordSignupAgreement(fakeDb({ app_config: ON }, [boom, { error: null }]).db, 'u', shown)).toBe(true);
    const { db, rpc } = fakeDb({ app_config: ON }, [boom]);
    expect(await recordSignupAgreement(db, 'u', shown)).toBe(false);
    expect(rpc).toHaveLength(2);
  });
});
