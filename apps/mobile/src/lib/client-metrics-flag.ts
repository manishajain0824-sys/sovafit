// The switch for the client side of client metrics (#170: clients add their own metrics, log every metric they see,
// rename or remove their own, and see the coach's tile layout).
//
// Who sees it: ONLY internal accounts (the owner, the head coach and the team): the same check, list and phone cache
// as logger v2 (useInternalAccount in logger-v2-flag.ts: public.analytics_internal(), which compares SHA-256 hashes of
// the signed-in email; no address is ever in the app). Every other client keeps the Metrics screen as it was before
// #170 (metrics-screen-legacy.tsx: the six built-in tiles, the old log sheet; no custom metrics, no Add a metric). The
// coach website and the database parts of #170 are not behind this switch.
// - CLIENT_METRICS_EVERYONE = true gives it to every client: a one-line over-the-air update, no build, no migration.
//   On for everyone since 3 Dec 2026; the legacy screen and sheet go in a follow-up.
import { useInternalAccount } from './logger-v2-flag';

/** Every client gets the new Metrics screen (not only internal accounts). On since 3 Dec 2026; false rolls it back: one OTA. */
export const CLIENT_METRICS_EVERYONE = true;

/** Whether the Metrics screen is the #170 one (custom metrics, Add a metric, the coach's layout). */
export function clientMetricsOn({ everyone, internal }: { everyone: boolean; internal: boolean }): boolean {
  return everyone || internal;
}

/** Whether the new Metrics screen is on for the signed-in user now (false while their internal answer is unknown). */
export function useClientMetrics(): boolean {
  return clientMetricsOn({ everyone: CLIENT_METRICS_EVERYONE, internal: useInternalAccount() });
}
