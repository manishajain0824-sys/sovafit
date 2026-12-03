// The client's Metrics screen. The #170 one (custom metrics, Add a metric, the coach's layout) is for internal accounts
// only until CLIENT_METRICS_EVERYONE is true (client-metrics-flag.ts); every other client keeps the screen as it was.
import { MetricsScreenLegacy } from '@/components/metrics/metrics-screen-legacy';
import { MetricsScreenV2 } from '@/components/metrics/metrics-screen-v2';
import { useClientMetrics } from '@/lib/client-metrics-flag';

export default function MetricsScreen() {
  return useClientMetrics() ? <MetricsScreenV2 /> : <MetricsScreenLegacy />;
}
