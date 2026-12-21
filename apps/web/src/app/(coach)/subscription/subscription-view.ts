import type { BillingStatus, TrialState } from '@caltracker/shared';

/**
 * What Settings → Subscription says about the plan, and whether the coach can pick one. Keyed on the billing status
 * (the trial clock may be missing): a plan can be chosen on the trial, on Free and after a plan ended; not while one is
 * running (active, past due) and never on a comped account.
 */
export function subscriptionView(input: {
  status: BillingStatus;
  state: TrialState;
  freeLimit: number;
  trialClientLimit: number;
  longDate: (iso: string) => string;
}): { summary: string; canChoose: boolean } {
  const { status, state, freeLimit, trialClientLimit, longDate } = input;
  switch (status) {
    case 'trialing':
      return {
        summary:
          state.kind === 'trial'
            ? `Free trial until ${longDate(state.endsAt)}: every feature, up to ${trialClientLimit} clients.`
            : `Free trial: every feature, up to ${trialClientLimit} clients.`,
        canChoose: true,
      };
    case 'free':
      return {
        summary:
          state.kind === 'ended'
            ? `Free plan: up to ${freeLimit} clients. Your free trial has ended; nothing was deleted.`
            : `Free plan: up to ${freeLimit} clients.`,
        canChoose: true,
      };
    case 'active':
      return { summary: 'Your plan is active. Thank you!', canChoose: false };
    case 'past_due':
      return { summary: 'Your last payment did not go through. Write to us below and we will help.', canChoose: false };
    case 'lapsed':
    case 'cancelled':
      return {
        summary: `Your plan has ended. The Free plan applies: up to ${freeLimit} clients. Nothing was deleted. Choose a plan below to start again.`,
        canChoose: true,
      };
    case 'comped':
      return { summary: 'Your account is free of charge. Nothing to do here.', canChoose: false };
  }
}
