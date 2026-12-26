import { beforeEach, describe, expect, it, vi } from 'vitest';

// A pending invite's window: rename (rename_invite), change plan (set_invite_plan) and change email (a new invite
// through send-invite, the old plan kept, then the old invite cancelled).

const INVITE = '00000000-0000-4000-8000-000000000011';
const NEW_INVITE = '00000000-0000-4000-8000-000000000012';
const PROGRAM = '00000000-0000-4000-8000-000000000013';
type Rpc = { name: string; payload: Record<string, unknown> };
const rpcs: Rpc[] = [];
const deletes: string[] = [];
const sends: unknown[] = [];
let rpcError: { code: string } | null = null;
let sendStatus = 'sent';
/** Per-send statuses, used in order before sendStatus. */
const sendQueue: string[] = [];
let sendFails = false;
let lookupFails = false;
let deleteRemoves = true;

const OLD = {
  id: INVITE,
  email: 'ana@old.test',
  first_name: 'Ana',
  last_name: 'Torres',
  expires_at: '2026-11-30T12:00:00Z',
  client_invite_plan_items: [{ program_id: PROGRAM, workout_id: null, start_on: '2026-11-10', position: 0 }],
};

function query(table: string) {
  let deleting = false;
  let byEmail = false;
  const builder = {
    select: () => builder,
    delete: () => ((deleting = true), builder),
    eq: (col: string, v: string) => {
      if (col === 'email') byEmail = true;
      if (deleting && col === 'id') deletes.push(v);
      return builder;
    },
    is: () => builder,
    maybeSingle: () =>
      Promise.resolve(
        table === 'client_invites' && byEmail
          ? lookupFails
            ? { data: null, error: { message: 'down' } }
            : { data: { id: NEW_INVITE, expires_at: 'x' }, error: null }
          : { data: OLD, error: null },
      ),
    then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: deleting && deleteRemoves ? [{ id: INVITE }] : [], error: null }).then(ok),
  };
  return builder;
}
const supabase = {
  from: query,
  rpc: (name: string, payload: Record<string, unknown>) => {
    rpcs.push({ name, payload });
    return Promise.resolve({ data: 1, error: rpcError });
  },
  functions: {
    invoke: (_name: string, { body }: { body: { invites: { email: string }[] } }) => {
      sends.push(body);
      if (sendFails) return Promise.resolve({ data: null, error: { message: 'down' } });
      const status = sendQueue.shift() ?? sendStatus;
      return Promise.resolve({ data: { results: body.invites.map((i) => ({ email: i.email, status })) }, error: null });
    },
  },
};

const reloaded = vi.hoisted(() => [] as string[]);
vi.mock('next/cache', () => ({ revalidatePath: (path: string) => void reloaded.push(path) }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: '00000000-0000-4000-8000-000000000001' }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(supabase) }));

import { changeInviteEmail, renameInvite, sendInvites, updateInvitePlan } from './actions';

beforeEach(() => {
  rpcs.length = 0;
  deletes.length = 0;
  sends.length = 0;
  reloaded.length = 0;
  rpcError = null;
  sendStatus = 'sent';
  sendQueue.length = 0;
  sendFails = false;
  lookupFails = false;
  deleteRemoves = true;
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-20T12:00:00Z'));
});

describe('sendInvites', () => {
  it('a resend passes the invite’s id on, and the list reloads also when nothing was sent (it was out of date)', async () => {
    sendStatus = 'error';
    const invite = { email: 'ana@example.com', firstName: 'Ana', lastName: 'Torres', inviteId: INVITE };
    expect(await sendInvites([invite])).toMatchObject({ ok: true, results: [{ status: 'error' }] });
    expect(sends).toMatchObject([{ invites: [invite] }]);
    expect(reloaded).toEqual(['/clients']);
  });
});

describe('renameInvite', () => {
  it('splits the one Name field into first and last name', async () => {
    expect(await renameInvite(INVITE, '  Ana Maria  Torres ')).toEqual({ ok: true });
    expect(rpcs[0]).toEqual({ name: 'rename_invite', payload: { p_invite_id: INVITE, p_first_name: 'Ana', p_last_name: 'Maria  Torres' } });
  });
  it('refuses a blank name and an accepted invite', async () => {
    expect(await renameInvite(INVITE, '  ')).toMatchObject({ ok: false, code: 'invite_first_name_invalid' });
    rpcError = { code: '55000' };
    expect(await renameInvite(INVITE, 'Ana')).toMatchObject({ ok: false, code: 'invite_already_used' });
  });
});

describe('updateInvitePlan', () => {
  it('keeps the new plan with the invite', async () => {
    expect(await updateInvitePlan({ inviteId: INVITE, plan: { kind: 'program', programId: PROGRAM, startOn: '2026-11-23' }, today: '2026-11-20' })).toEqual({ ok: true });
    expect(rpcs[0]).toEqual({ name: 'set_invite_plan', payload: { p_invite_id: INVITE, p_program_id: PROGRAM, p_start_on: '2026-11-23' } });
  });
  it('refuses a day in the past', async () => {
    expect(await updateInvitePlan({ inviteId: INVITE, plan: { kind: 'program', programId: PROGRAM, startOn: '2026-11-19' }, today: '2026-11-20' })).toMatchObject({ ok: false });
    expect(rpcs).toHaveLength(0);
  });
});

describe('changeInviteEmail', () => {
  it('invites the new email with the same name, keeps the plan (from today on), then cancels the old invite', async () => {
    expect(await changeInviteEmail({ inviteId: INVITE, email: 'ANA@new.test', today: '2026-11-20' })).toMatchObject({
      ok: true,
      inviteId: NEW_INVITE,
      planError: null,
      oldCancelled: true,
    });
    expect(sends[0]).toMatchObject({ invites: [{ email: 'ana@new.test', firstName: 'Ana', lastName: 'Torres' }] });
    expect(rpcs[0]).toEqual({ name: 'set_invite_plan', payload: { p_invite_id: NEW_INVITE, p_program_id: PROGRAM, p_start_on: '2026-11-20' } });
    expect(deletes).toEqual([INVITE]);
  });
  it('says so when the old invite could not be cancelled, or the plan could not be kept', async () => {
    deleteRemoves = false;
    expect(await changeInviteEmail({ inviteId: INVITE, email: 'ana@new.test', today: '2026-11-20' })).toMatchObject({ ok: true, oldCancelled: false });
    deleteRemoves = true;
    lookupFails = true;
    deletes.length = 0;
    expect(await changeInviteEmail({ inviteId: INVITE, email: 'ana@new2.test', today: '2026-11-20' })).toMatchObject({
      ok: true,
      inviteId: null,
      planError: null,
      oldCancelled: false,
      keptOld: 'lookup',
    });
    // The old invite (and its plan) stays.
    expect(deletes).toEqual([]);
  });

  it('keeps the old invite and its plan when the plan can not be copied to the new one', async () => {
    rpcError = { code: '22023' };
    expect(await changeInviteEmail({ inviteId: INVITE, email: 'ana@new3.test', today: '2026-11-20' })).toMatchObject({
      ok: true,
      inviteId: null,
      planError: null,
      keptOld: 'plan',
    });
    expect(deletes).toEqual([]);
  });

  it('changes nothing when the new invite is not sent', async () => {
    sendStatus = 'already_member';
    expect(await changeInviteEmail({ inviteId: INVITE, email: 'ana@new.test', today: '2026-11-20' })).toMatchObject({ ok: true, inviteId: null });
    expect(deletes).toEqual([]);
    expect(rpcs).toHaveLength(0);
  });
  describe('at the client limit', () => {
    it('moves the invite (seat, plan and all) to the new email in place, then sends it there: nothing is deleted', async () => {
      sendQueue.push('client_limit', 'resent');
      expect(await changeInviteEmail({ inviteId: INVITE, email: 'ana@new.test', today: '2026-11-20' })).toMatchObject({
        ok: true,
        result: { status: 'resent' },
        inviteId: INVITE,
        planError: null,
        oldCancelled: true,
        keptOld: null,
      });
      expect(rpcs).toEqual([{ name: 'move_invite_email', payload: { p_invite_id: INVITE, p_email: 'ana@new.test' } }]);
      expect(sends).toHaveLength(2);
      expect(deletes).toEqual([]);
    });

    it('keeps the invite and its plan when the send after the move fails (Resend works on the new email)', async () => {
      sendQueue.push('client_limit', 'error');
      expect(await changeInviteEmail({ inviteId: INVITE, email: 'ana@new.test', today: '2026-11-20' })).toMatchObject({
        ok: true,
        result: { status: 'error' },
        inviteId: INVITE,
        oldCancelled: true,
      });
      expect(deletes).toEqual([]);
      expect(rpcs.map((r) => r.name)).toEqual(['move_invite_email']);
    });

    it('keeps the invite when send-invite can not be reached after the move', async () => {
      sendQueue.push('client_limit');
      const invoke = supabase.functions.invoke;
      let calls = 0;
      supabase.functions.invoke = (name, args) => (++calls === 2 ? ((sendFails = true), invoke(name, args)) : invoke(name, args));
      try {
        expect(await changeInviteEmail({ inviteId: INVITE, email: 'ana@new.test', today: '2026-11-20' })).toMatchObject({
          ok: true,
          result: { status: 'error' },
          inviteId: INVITE,
        });
      } finally {
        supabase.functions.invoke = invoke;
      }
      expect(deletes).toEqual([]);
    });

    it('changes nothing when the move is refused (an invite for the new email is already there)', async () => {
      sendQueue.push('client_limit');
      rpcError = { code: '23505' };
      expect(await changeInviteEmail({ inviteId: INVITE, email: 'ana@new.test', today: '2026-11-20' })).toMatchObject({
        ok: true,
        result: { status: 'client_limit' },
        inviteId: null,
        oldCancelled: false,
      });
      expect(sends).toHaveLength(1);
      expect(deletes).toEqual([]);
    });

    it('changes nothing for an expired invite (it holds no seat to hand over)', async () => {
      sendQueue.push('client_limit');
      vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
      expect(await changeInviteEmail({ inviteId: INVITE, email: 'ana@new.test', today: '2026-12-01' })).toMatchObject({
        ok: true,
        result: { status: 'client_limit' },
        inviteId: null,
      });
      expect(rpcs).toEqual([]);
      expect(deletes).toEqual([]);
    });
  });

  it('refuses the same email or a bad one', async () => {
    expect(await changeInviteEmail({ inviteId: INVITE, email: 'Ana@Old.test', today: '2026-11-20' })).toMatchObject({ ok: false, code: 'invite_email_same' });
    expect(await changeInviteEmail({ inviteId: INVITE, email: 'nope', today: '2026-11-20' })).toMatchObject({ ok: false, code: 'invite_email_invalid' });
    expect(sends).toHaveLength(0);
  });
});
