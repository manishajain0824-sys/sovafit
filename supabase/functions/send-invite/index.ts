import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  SendInvitesRequest,
  type SendInvitesResponse,
  selfInviteMessage,
} from '@caltracker/shared';
import { renderInviteEmail } from './email.ts';
import { upgradeLegacyInvites } from './legacy.ts';
import { createMailer, type Mailer } from './mailer.ts';
import { reserveSeat } from './seat.ts';
import { withErrorReporting } from '../_shared/report-error.ts';
import { secretKey, publishableKey } from '../_shared/keys.ts';

export interface HandlerDeps {
  mailer: Mailer;
  supabaseAdmin: SupabaseClient;
  supabaseUrl: string;
  anonKey: string;
  /** Undefined means PUBLIC_SITE_URL is not set. */
  publicSiteUrl: string | undefined;
  /** True when invites go out through Resend (a real, public site URL is then required). */
  usesResend?: boolean;
  /** Minimum gap between sends, in ms. Resend allows 2 requests/second. 0 disables pacing. */
  sendIntervalMs?: number;
  /**
   * Time budget for one request, in ms (default 120 s). Edge Functions are cut off at 150 s, so rows not
   * reached in time are reported as `error` ("add this client again") and left untouched instead of half-processed.
   */
  budgetMs?: number;
  /** Clock, injectable for tests. */
  now?: () => number;
  /** A resend within this window of the last send changes nothing (default 2 min). */
  resendCooldownMs?: number;
  /** The caller-scoped client (runs RPCs with the caller's JWT). Injectable for tests. */
  createCallerClient?: (authHeader: string) => SupabaseClient;
}

const DEFAULT_BUDGET_MS = 120_000;
const DEFAULT_RESEND_COOLDOWN_MS = 2 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Shown for rows that were never written (no Pending row exists, so there is no Resend button). */
const NOT_SENT_MESSAGE = 'Not sent — add this client again';
/** A resend whose invite is no longer open for that email (the same words whatever the reason). */
const INVITE_CHANGED_MESSAGE = 'This invite was changed or cancelled, so nothing was sent.';
const ANOTHER_COACH_MESSAGE =
  "This person already trains with another coach on Sovafit. They'll need to leave that coach first.";
/**
 * The database's invite quota (take_invite_quota, migration 20261128200000_rate_limits.sql) refuses with HTTP 429
 * (SQLSTATE PT429) and one of these keywords as the message. Shown on the row instead of "try Resend".
 */
export const INVITE_LIMIT_MESSAGES: Record<string, string> = {
  invite_limit_workspace: 'Daily invite limit reached (200 emails a day). Try again tomorrow.',
  invite_limit_address: 'This email has already been invited 3 times today. Try again tomorrow.',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

type Result = SendInvitesResponse['results'][number];

export function createHandler(deps: HandlerDeps) {
  const { mailer, supabaseAdmin: admin } = deps;
  const siteUrl = deps.publicSiteUrl?.replace(/\/+$/, '');
  const sendIntervalMs = deps.sendIntervalMs ?? 0;
  const budgetMs = deps.budgetMs ?? DEFAULT_BUDGET_MS;
  const clock = deps.now ?? Date.now;
  const cooldownMs = deps.resendCooldownMs ?? DEFAULT_RESEND_COOLDOWN_MS;
  let lastSendAt = 0;

  return async (req: Request): Promise<Response> => {
    const startedAt = clock();
    if (req.method !== 'POST')
      return json({ error: 'Method not allowed' }, 405);

    // Real emails with a localhost link would be useless (and misleading), so refuse to send.
    if (deps.usesResend && !siteUrl) {
      console.error(
        'send-invite: RESEND_API_KEY is set but PUBLIC_SITE_URL is not; refusing to send invites',
      );
      return json({ error: 'Server misconfigured' }, 500);
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer '))
      return json({ error: 'Unauthorized' }, 401);

    // User-scoped client: identity and coach check run as the caller.
    const caller = deps.createCallerClient
      ? deps.createCallerClient(authHeader)
      : createClient(deps.supabaseUrl, deps.anonKey, {
          global: { headers: { Authorization: authHeader } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
    const { data: userData, error: userError } = await caller.auth.getUser(
      authHeader.slice('Bearer '.length),
    );
    if (userError || !userData.user)
      return json({ error: 'Unauthorized' }, 401);
    const userId = userData.user.id;
    const callerEmail = userData.user.email?.toLowerCase();

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return json({ error: 'Invalid JSON body' }, 400);
    }
    // TEMPORARY: also accepts the old `{ fullName }` invites for one release (see legacy.ts).
    const parsed = SendInvitesRequest.safeParse(upgradeLegacyInvites(raw));
    if (!parsed.success)
      return json(
        { error: 'Invalid request', issues: parsed.error.issues },
        400,
      );
    const { workspaceId, invites } = parsed.data;

    // Authorization happens before any service-role access.
    const { data: isCoach, error: coachError } = await caller.rpc(
      'is_coach_of',
      {
        ws: workspaceId,
      },
    );
    if (coachError) return json({ error: 'Could not verify permissions' }, 500);

    // Not a coach here: an admin (support or above, two-step done) may send for any workspace, with the same rules.
    // admin_can_invite raises 42501 for anyone else and writes the admin's audit row. The invite is sent as the
    // workspace owner: their name is in the email and the invite is theirs (created_by), as if they had sent it.
    let senderId = userId;
    // Admins (support) see who is a coach or trains elsewhere; coaches don't (see processOne).
    let asAdmin = false;
    if (isCoach !== true) {
      const { data: canInvite, error: adminError } = await caller.rpc(
        'admin_can_invite',
        {
          p_workspace_id: workspaceId,
          p_emails: [...new Set(invites.map((i) => i.email))],
        },
      );
      // Any failure refuses: a non-coach gets 403 whatever went wrong. Unexpected errors are logged here.
      if (adminError && adminError.code !== '42501') {
        console.error('send-invite: admin_can_invite failed', adminError.code, adminError.message);
      }
      if (adminError || canInvite !== true) return json({ error: 'Forbidden' }, 403);
      const { data: owner, error: ownerError } = await admin
        .from('workspace_members')
        .select('user_id')
        .eq('workspace_id', workspaceId)
        .eq('role', 'owner')
        .limit(1)
        .maybeSingle();
      if (ownerError) return json({ error: 'Could not verify permissions' }, 500);
      if (!owner) return json({ error: 'Forbidden' }, 403);
      senderId = owner.user_id;
      asAdmin = true;
    }

    const [{ data: workspace }, { data: profile }] = await Promise.all([
      admin.from('workspaces').select('name').eq('id', workspaceId).single(),
      admin.from('profiles').select('full_name').eq('id', senderId).single(),
    ]);
    const workspaceName = workspace?.name ?? 'Sovafit';
    // The subject names the coach in full ("Sam Lee invited you"); the greeting uses the client's first name.
    const coachName = profile?.full_name?.trim() || 'Your coach';

    // Dedupe by email so one request cannot race itself.
    const unique = [...new Map(invites.map((i) => [i.email, i])).values()];

    const { data: members, error: lookupError } = await admin.rpc(
      'lookup_members_by_email',
      {
        emails: unique.map((i) => i.email),
      },
    );
    if (lookupError)
      return json({ error: 'Could not look up recipients' }, 500);
    const byEmail = new Map<string, { role: string; workspace_id: string }[]>();
    for (const m of members ?? []) {
      byEmail.set(m.email, [...(byEmail.get(m.email) ?? []), m]);
    }

    const results: Result[] = [];
    for (const invite of unique) {
      if (clock() - startedAt >= budgetMs) {
        // Out of time: touch nothing for this row (no row written, no token rotated).
        results.push({
          email: invite.email,
          status: 'error',
          message: NOT_SENT_MESSAGE,
        });
        continue;
      }
      results.push(await processOne(invite, byEmail.get(invite.email) ?? []));
    }
    return json({ results } satisfies SendInvitesResponse);

    async function processOne(
      invite: { email: string; firstName: string; lastName: string; inviteId?: string | undefined },
      memberships: { role: string; workspace_id: string }[],
    ): Promise<Result> {
      const { email, firstName, lastName, inviteId } = invite;
      try {
        const isCoachAccount = memberships.some((m) => m.role === 'owner' || m.role === 'staff');
        if (isCoachAccount) {
          // Inviting yourself: point at the +client address that reaches the same inbox.
          if (callerEmail && email === callerEmail)
            return { email, status: 'is_coach', message: selfInviteMessage(callerEmail) };
          // A coach of this workspace is no secret to its coaches, nor to an admin.
          if (asAdmin || memberships.some((m) => m.role !== 'client' && m.workspace_id === workspaceId))
            return { email, status: 'is_coach' };
          // Security review L5: a coach must not learn whether an address belongs to a coach of another workspace,
          // so the answer and the stored invite are the same as for anyone else. No email goes out (accept-invite
          // refuses coach accounts, so the link could never be used).
        }
        const clientOf = memberships.find((m) => m.role === 'client');
        if (clientOf?.workspace_id === workspaceId)
          return { email, status: 'already_member' };
        // Likewise (L5): only an admin is told that the person trains with another coach. The invitee finds out when
        // they open the link (accept-invite answers other_coach).
        const tellOtherCoach = asAdmin && clientOf !== undefined;

        const { data: existing, error: findError } = await admin
          .from('client_invites')
          .select('id, sent_at')
          .eq('workspace_id', workspaceId)
          .eq('email', email)
          .is('accepted_at', null)
          .maybeSingle();
        if (findError) throw findError;

        // A resend names its invite. If the open invite for this email is another one, or there is none (its email was
        // changed, it was replaced or cancelled, or it belongs to another workspace), inviting the email again would
        // send a stranger or a mistyped address a working link: write nothing, send nothing, count nothing.
        const inviteChanged = (): Result => ({ email, status: 'error', message: INVITE_CHANGED_MESSAGE });
        if (inviteId && existing?.id !== inviteId) return inviteChanged();

        // Double-click / retry guard: an email went out moments ago, so its link is still good.
        // Do not rotate the token (that would kill the link already in the inbox) and do not email again.
        const sentMomentAgo = (): Result => ({
          email,
          status: tellOtherCoach ? 'with_another_coach' : 'resent',
          message: tellOtherCoach
            ? ANOTHER_COACH_MESSAGE
            : 'Already sent a moment ago. The link in that email still works.',
        });
        if (existing && Date.now() - new Date(existing.sent_at).getTime() < cooldownMs) {
          return sentMomentAgo();
        }

        // Security review M1: at most 200 invite emails per workspace and 3 per address per day, counted in the
        // database before anything is written (a refused row keeps its old link and gets no email).
        const { error: quotaError } = await admin.rpc('take_invite_quota', {
          p_workspace_id: workspaceId,
          p_email: email,
        });
        if (quotaError) {
          const limit = INVITE_LIMIT_MESSAGES[quotaError.message];
          if (limit) return { email, status: 'error', message: limit };
          throw quotaError;
        }
        // Counted, but no email will go out after all: hand it back so failures don't use up the day's quota.
        // Best effort: a failure here only costs one count.
        const giveBack = async () => {
          const { error } = await admin.rpc('give_back_invite_quota', { p_workspace_id: workspaceId, p_email: email });
          if (error) console.error('send-invite: give_back_invite_quota failed', error.code, error.message);
        };

        const token = newToken();
        const now = new Date();
        const expiresAt = new Date(now.getTime() + 14 * DAY_MS);
        const tokenHash = await sha256Hex(token);

        // Insert, rotate or re-activate through reserve_invite_seat (coach billing step 4): it takes a seat only when one
        // is free (while billing is enforced), and writes only if the invite is still as read above (compare-and-swap
        // on sent_at). Otherwise a concurrent request already sent a fresh link, and rotating again would kill it.
        const reserved = await reserveSeat(admin, {
          p_ws: workspaceId,
          p_email: email,
          p_token_hash: tokenHash,
          p_expires_at: expiresAt.toISOString(),
          p_first_name: firstName,
          p_last_name: lastName,
          p_created_by: senderId,
          p_expect_sent_at: existing?.sent_at ?? null,
        });
        if (reserved.kind === 'limit') {
          await giveBack();
          return { email, status: 'client_limit', message: reserved.message };
        }
        if (reserved.kind === 'lost') {
          await giveBack();
          // Lost to the client accepting the invite just now (not to another send): say they joined.
          if (existing) {
            const { data: now, error } = await admin.from('client_invites').select('email, accepted_at').eq('id', existing.id).maybeSingle();
            if (now?.accepted_at) return { email, status: 'already_member' };
            // Changed or cancelled since it was read above: no email went out to this address a moment ago.
            if (inviteId && !error && now?.email !== email) return inviteChanged();
          }
          return sentMomentAgo();
        }

        if (isCoachAccount) return { email, status: existing ? 'resent' : 'sent' };

        const message = renderInviteEmail({
          clientFirstName: firstName,
          coachName,
          workspaceName,
          acceptUrl: `${siteUrl ?? 'http://localhost:3000'}/invite/${token}`,
          expiresAt,
        });
        try {
          const wait = lastSendAt + sendIntervalMs - Date.now();
          if (wait > 0) await new Promise((r) => setTimeout(r, wait));
          lastSendAt = Date.now();
          await mailer.send({ to: email, ...message });
        } catch (err) {
          console.error(
            'send-invite: email failed',
            err instanceof Error ? err.message : 'unknown',
          );
          await giveBack();
          // Nothing was delivered, so Resend must not be blocked by the cooldown: backdate the send.
          // (expires_at must stay within 14 days of sent_at, so it moves with it.)
          const backdated = new Date(
            now.getTime() - cooldownMs - 1000,
          );
          await admin
            .from('client_invites')
            .update({
              sent_at: backdated.toISOString(),
              expires_at: new Date(backdated.getTime() + 14 * DAY_MS).toISOString(),
            })
            .eq('workspace_id', workspaceId)
            .eq('email', email)
            .is('accepted_at', null);
          return {
            email,
            status: 'error',
            message: "We couldn't send this email. Use Resend to try again.",
          };
        }

        if (tellOtherCoach)
          return {
            email,
            status: 'with_another_coach',
            message: ANOTHER_COACH_MESSAGE,
          };
        return { email, status: existing ? 'resent' : 'sent' };
      } catch (err) {
        console.error(
          'send-invite: row failed',
          err instanceof Error ? err.message : 'unknown',
        );
        return {
          email,
          status: 'error',
          message: 'Something went wrong. Please try again.',
        };
      }
    }
  };
}

if (import.meta.main) {
  const env = Deno.env;
  const usesResend = Boolean(env.get('RESEND_API_KEY'));
  Deno.serve(
    withErrorReporting(
      'fn:send-invite',
      createHandler({
        mailer: createMailer(env),
        supabaseAdmin: createClient(
          env.get('SUPABASE_URL')!,
          secretKey(env),
          { auth: { persistSession: false, autoRefreshToken: false } },
        ),
        supabaseUrl: env.get('SUPABASE_URL')!,
        anonKey: publishableKey(env),
        publicSiteUrl:
          env.get('PUBLIC_SITE_URL') ??
          (usesResend ? undefined : 'http://localhost:3000'),
        usesResend,
        // Resend allows 2 requests/second: keep a gap a little over 500ms between sends.
        sendIntervalMs: usesResend ? 550 : 0,
      }),
    ),
  );
}
