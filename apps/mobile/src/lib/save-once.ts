/**
 * Runs a save at most once at a time: a second call while the first is still going is ignored (React state would still
 * read "not busy" until the next render, so the guard is a ref). Resolves true when the task finished, false when it was
 * ignored or failed (the guard is released on failure so the person can try again; `onFail` shows the message).
 */
export async function saveOnce(guard: { current: boolean }, task: () => Promise<void>, onFail: (e: unknown) => void): Promise<boolean> {
  if (guard.current) return false;
  guard.current = true;
  try {
    await task();
    return true;
  } catch (e) {
    guard.current = false;
    onFail(e);
    return false;
  }
}
