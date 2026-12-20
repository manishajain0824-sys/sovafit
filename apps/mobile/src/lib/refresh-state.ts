/**
 * Runs a pull-to-refresh reload and reports whether it is running (audit D4), so the spinner shows for exactly as long
 * as the reload takes. A failed reload just stops the spinner: the screen shows its own error.
 */
export async function trackRefresh(run: (() => Promise<unknown>) | undefined, setRefreshing: (on: boolean) => void): Promise<void> {
  if (!run) return;
  setRefreshing(true);
  try {
    await run();
  } catch {
    // The screen's own load state says what went wrong.
  } finally {
    setRefreshing(false);
  }
}
