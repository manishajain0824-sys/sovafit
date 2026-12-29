import {
  type ErrorCode,
  AcceptInviteResponse,
  INVITE_TOKEN_PATTERN,
  type AcceptInviteReason,
  type AcceptInviteRequest,
  UNDER_18_MESSAGE,
  type Database,
} from '@caltracker/shared';
import { FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js';
import { isNoSignal } from './network-failure';

// Join from the invite link (docs/superpowers/specs/2026-11-05-invite-join-design.md).

type Client = Pick<SupabaseClient<Database>, 'rpc' | 'functions' | 'auth'>;

export type InviteDetails =
  | { status: 'valid'; workspaceName: string; email: string; firstName: string; lastName: string }
  | { status: 'expired' | 'used' | 'not_found' | 'offline' | 'server' };

/** What the coach entered for this invite, so the Join screen can pre-fill it. Never throws. */
export async function loadInvite(client: Client, token: string | undefined): Promise<InviteDetails> {
  if (!token || !INVITE_TOKEN_PATTERN.test(token)) return { status: 'not_found' };
  try {
    const { data, error } = await client.rpc('get_invite_preview', { token });
    // A response with an error code came from the server (it refused); no code means the request never got through.
    if (error) return { status: error.code ? 'server' : isNoSignal(error) ? 'offline' : 'server' };
    const row = data[0];
    if (!row) return { status: 'not_found' };
    if (row.status === 'valid' && row.workspace_name && row.email) {
      return {
        status: 'valid',
        workspaceName: row.workspace_name,
        email: row.email,
        firstName: row.first_name ?? '',
        lastName: row.last_name ?? '',
      };
    }
    if (row.status === 'accepted') return { status: 'used' };
    if (row.status === 'expired') return { status: 'expired' };
    return { status: 'not_found' };
  } catch (e) {
    return { status: isNoSignal(e) ? 'offline' : 'server' };
  }
}

export type JoinFailure =
  | { ok: false; reason: AcceptInviteReason | 'offline' | 'server' }
  /** The account exists and is linked, but signing in right after failed: they can sign in normally. */
  | { ok: false; reason: 'joined_sign_in_failed'; email: string };
export type JoinResult = { ok: true; email: string; userId: string } | JoinFailure;

async function readBody(error: FunctionsHttpError): Promise<unknown> {
  try {
    return await (error.context as Response).json();
  } catch {
    return null;
  }
}

type Answer = AcceptInviteResponse | { ok: false; reason: 'offline' | 'server' };

/** One call of accept-invite. Never throws. */
async function acceptInvite(client: Client, input: AcceptInviteRequest): Promise<Answer> {
  let body: unknown;
  try {
    const res = await client.functions.invoke<unknown>('accept-invite', { body: input });
    // functions-js types the error as any.
    const error: unknown = res.error;
    const data = res.data;
    if (error instanceof FunctionsFetchError) return { ok: false, reason: isNoSignal(error) ? 'offline' : 'server' };
    body = error instanceof FunctionsHttpError ? await readBody(error) : error ? null : data;
  } catch (e) {
    return { ok: false, reason: isNoSignal(e) ? 'offline' : 'server' };
  }
  const parsed = AcceptInviteResponse.safeParse(body);
  return parsed.success ? parsed.data : { ok: false, reason: 'server' };
}

/** Creates the account from the invite, then signs in. A signed-in session takes the app to Today. Never throws. */
export async function joinInvite(client: Client, input: AcceptInviteRequest): Promise<JoinResult> {
  const { agreement, ...plain } = input;
  let answer = await acceptInvite(client, input);
  // A server that doesn't know this app's text answers invalid_request before it creates anything. That must not keep
  // anyone from joining: join without it (the phone keeps the yes and sends it later, join-consent.ts).
  if (agreement && !answer.ok && answer.reason === 'invalid_request') answer = await acceptInvite(client, plain);
  if (!answer.ok) return answer;

  const { email } = answer;
  const { data, error } = await client.auth.signInWithPassword({ email, password: input.password });
  if (error) return { ok: false, reason: 'joined_sign_in_failed', email };
  return { ok: true, email, userId: data.user.id };
}

/** Plain-language copy for each way joining can fail. */
const JOIN_CODES: Record<JoinFailure['reason'], ErrorCode> = {
  not_found: 'join_link_invalid',
  expired: 'join_link_expired',
  used: 'join_link_used',
  account_exists: 'account_exists',
  coach_account: 'join_coach_account',
  other_coach: 'join_other_coach',
  weak_password: 'password_weak',
  invalid_request: 'join_invalid_request',
  under_18: 'dob_under_18',
  offline: 'network_offline',
  server: 'server_error',
  joined_sign_in_failed: 'join_sign_in_failed',
};

/** The error code sent when the invite screen shows this reason. */
export function joinCode(reason: JoinFailure['reason']): ErrorCode {
  return JOIN_CODES[reason];
}

export function joinMessage(reason: JoinFailure['reason'], workspaceName: string): string {
  switch (reason) {
    case 'not_found':
      return "This invite link isn't valid. Ask your coach to send a new one.";
    case 'expired':
      return 'This invite has expired. Ask your coach to send a new one.';
    case 'used':
      return 'This invite has already been used. Sign in instead.';
    case 'account_exists':
      return `You already have an account. Sign in to join ${workspaceName}.`;
    case 'coach_account':
      return 'This email is a coach account. Ask your coach to invite a different email.';
    case 'other_coach':
      return 'This account already trains with another coach on Sovafit.';
    case 'weak_password':
      return 'Choose a stronger password: make it longer, or mix in numbers and symbols.';
    case 'invalid_request':
      return 'Check your name, date of birth and password, then try again.';
    case 'under_18':
      return UNDER_18_MESSAGE;
    case 'offline':
      return 'No connection. Check your internet and try again.';
    case 'server':
      return 'Something went wrong. Please try again.';
    case 'joined_sign_in_failed':
      return "You're all set. Sign in with your email and new password.";
  }
}
