/**
 * One tap on a heart: the new state shows at once and the save runs behind it; a save that fails puts the heart back.
 * Answers whether it saved (false: show the "couldn't update" line).
 */
export async function heartNow(was: boolean, show: (on: boolean) => void, write: (on: boolean) => Promise<unknown>): Promise<boolean> {
  show(!was);
  try {
    await write(!was);
    return true;
  } catch {
    show(was);
    return false;
  }
}
