import { TRIAL_DAYS } from '@caltracker/shared';

/** The trial length as the site words it, always derived from the price book so it matches the Terms and Refund pages. */
export const TRIAL_LENGTH = `${TRIAL_DAYS} days`;

/** The site's main button: the trial while sign-up is open (app_config.billing_enabled), "Request access" until then. */
export function ctaLabel(trialOpen: boolean): string {
  return trialOpen ? 'Start free trial' : 'Request access';
}
