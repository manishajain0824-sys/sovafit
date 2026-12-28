// Delete account's "Are you sure?" step (P16, audit G5 section 12A, mockup frame c8). The typed-DELETE gate stays as it
// is; a tap on "Delete my account" now opens this dialog, and only its Yes runs the existing deletion (delete-account.ts,
// unchanged). Pure, so No / Yes are unit-tested without a renderer.

/** Wording from luis-wording.md (G5): Luis signs it off before release. */
export const DELETE_CONFIRM_COPY = {
  title: 'Are you sure?',
  body: 'This cannot be undone.',
  no: 'No',
  yes: 'Yes, delete my account',
} as const;

export type DeleteConfirmAnswer = 'yes' | 'no';

/** How long Yes is ignored after the question opens: it can open under the finger that tapped "Delete my account". */
export const YES_WAIT_MS = 500;

/**
 * Answers the dialog. Yes in the first half second does nothing at all (`openFor`: ms since the question opened), so the
 * second tap of a fast double tap can't delete; No works at once. Otherwise both answers close it; nothing else is touched (the typed DELETE and any password stay).
 * Yes then runs `deleteNow` (the screen's existing confirm()) once: a second Yes while one is running does nothing,
 * so a double tap can never send two deletions. `running` is the screen's ref, cleared when the run settles.
 */
export function answerDeleteConfirm(
  answer: DeleteConfirmAnswer,
  running: { current: boolean },
  close: () => void,
  deleteNow: () => Promise<void>,
  openFor: number,
): void {
  if (answer === 'yes' && !(openFor >= YES_WAIT_MS)) return;
  close();
  if (answer !== 'yes' || running.current) return;
  running.current = true;
  void deleteNow().finally(() => {
    running.current = false;
  });
}
