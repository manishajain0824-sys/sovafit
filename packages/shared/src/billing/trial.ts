// What the coach site shows about the trial (spec §4 steps 3 and 5): days left, then the Free plan.

/** Same names as the billing_status enum. */
export type BillingStatus = 'trialing' | 'free' | 'active' | 'past_due' | 'lapsed' | 'cancelled' | 'comped';

export type TrialState =
  | { kind: 'none' }
  | { kind: 'trial'; daysLeft: number; endsAt: string }
  /** The trial is over and nothing was bought: the Free plan's limit applies. */
  | { kind: 'ended' };

const DAY_MS = 86_400_000;

/**
 * `trialEndsAt` null means no trial clock (admin-made workspaces before launch): nothing to show. Days left round up,
 * so the last few hours still read "1 day left".
 */
export function trialState(
  input: { billingEnabled: boolean; status: BillingStatus | null; trialEndsAt: string | null; planStarting?: boolean },
  now: Date,
): TrialState {
  if (!input.billingEnabled || !input.trialEndsAt) return { kind: 'none' };
  const end = Date.parse(input.trialEndsAt);
  if (Number.isNaN(end)) return { kind: 'none' };
  const left = end - now.getTime();
  if (input.status === 'trialing' && left > 0) {
    return { kind: 'trial', daysLeft: Math.max(1, Math.ceil(left / DAY_MS)), endsAt: input.trialEndsAt };
  }
  // Solo waiting for its first charge: the trial limit holds for 48 h after the end (private.client_limit), so no "ended".
  if (input.status === 'trialing' && input.planStarting && -left < 2 * DAY_MS) return { kind: 'none' };
  if (input.status === 'free' || input.status === 'trialing') return { kind: 'ended' };
  return { kind: 'none' };
}
