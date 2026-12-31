/** Shapes of the jsonb the admin_* functions return (see supabase/migrations/20261109010100_admin_reads.sql). */

export type Overview = {
  coaches: { total: number; active7: number; new7: number };
  clients: { total: number; active7: number; new7: number };
  workouts: { this_week: number; last_week: number };
  meals: { this_week: number; last_week: number };
  system: {
    last_push_run_at: string | null;
    last_push_status: string | null;
    push_failed_24h: number;
    invites_sent_today: number;
    app_versions: Array<{ version: string; devices: number }>;
  };
};

export type CoachSummary = {
  user_id: string;
  name: string;
  clients: Array<{ user_id: string; name: string }>;
  programs: Array<{ id: string; name: string; weeks: number }>;
  meals_shared: number;
  median_reply_minutes_30d: number | null;
  /** The "Two-step sign-in" panel (SEC4). */
  two_step: {
    passkeys: string[];
    authenticator: boolean;
    recovery_codes_left: number;
    set_up: boolean | null;
    last_signin_at: string | null;
    last_signin_method: 'passkey' | 'totp' | 'recovery' | 'trusted_device' | 'setup' | null;
  };
};

/** "passkey", "code", … for "Last sign-in · Today 9:12 · passkey". */
export const SIGNIN_METHOD_LABEL: Record<NonNullable<CoachSummary['two_step']['last_signin_method']>, string> = {
  passkey: 'passkey',
  totp: 'authenticator code',
  recovery: 'recovery code',
  trusted_device: 'trusted device',
  setup: 'first set-up',
};

export type ClientDetail = {
  user_id: string;
  name: string;
  email: string | null;
  workspace_id: string | null;
  coach: { user_id: string; name: string } | null;
  joined_at: string | null;
  email_confirmed: boolean;
  last_sign_in_at: string | null;
  devices: Array<{ app_version: string | null; last_seen_at: string }>;
  notifications_on: boolean;
  last_sync_at: string | null;
  /** Pushes in the last 7 days that did not reach the phone: no_device, expired or failed (error only for failed). */
  push_errors: Array<{ at: string; type: string; outcome: 'no_device' | 'expired' | 'failed'; error: string | null }>;
  removed: {
    workspace_id: string;
    workspace_name: string;
    removed_at: string;
    email: string;
    first_name: string;
    last_name: string;
  } | null;
};

export type ViewAsSnapshot = {
  profile: { name: string; units: string } | null;
  coach: { name: string } | null;
  today: { date: string; workouts: Array<{ id: string; name: string; status: 'planned' | 'in_progress' | 'done' }> };
  week: { done: number; planned: number };
  recent_logs: Array<{ id: string; title: string; finished_at: string; duration_s: number | null; volume: number | null }>;
  meals_today: Array<{ name: string; kcal: number | null; protein_g: number | null }>;
  targets: { kcal: number | null; protein_g: number | null } | null;
  goal: { text: string; target_date: string | null } | null;
  coach_meals: number;
  bests: Array<{ exercise: string; weight: number | null; reps: number | null; at: string }>;
};

/**
 * The database builds these objects (jsonb_build_object), so their shape is fixed by the migration; this is the one
 * place the untyped Json is read as that shape.
 */
export function fromJson<T>(value: unknown): T {
  return value as T;
}

/** "Luca Banks", or a stand-in when the profile has no name yet. */
export function nameOr(name: string | null | undefined, fallback = 'No name yet'): string {
  const trimmed = name?.trim();
  return trimmed ? trimmed : fallback;
}

/** "~3 h", "~25 min", or "—". */
export function replyTimeLabel(minutes: number | null): string {
  if (minutes === null) return '—';
  if (minutes < 60) return `~${Math.round(minutes)} min`;
  return `~${Math.round(minutes / 60)} h`;
}

/** Plain words for an audit action. */
export function auditActionLabel(action: string): string {
  const labels: Record<string, string> = {
    set_admin: 'Added or changed an admin',
    start_two_step: 'Started two-step set-up',
    set_up_two_step: 'Set up two-step',
    remove_admin: 'Removed an admin',
    cancel_invite: 'Cancelled an invite',
    check_billing_subscription: 'Checked a subscription with Razorpay',
    handle_billing_item: 'Marked a billing item as handled',
    remove_client: 'Removed a client from their coach',
    move_client: 'Moved a client to another coach',
    password_reset: 'Sent a password reset',
    send_test_push: 'Sent a test notification',
    log_timeline_view: 'Opened a timeline',
    view_as_snapshot: 'Opened View as',
    resend_invite: 'Resent an invite',
    approve_shared_food: 'Approved a shared food',
    fix_shared_food: 'Fixed and shared a food',
    delete_shared_food: 'Deleted a shared food',
    add_coach: 'Added a coach',
    delete_coach: 'Deleted a coach',
    reset_two_step: 'Reset a coach’s two-step sign-in',
  };
  return labels[action] ?? action;
}
