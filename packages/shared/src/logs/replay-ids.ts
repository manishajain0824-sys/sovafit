/**
 * Ids for ONE tap of an edit that may run more than once (a save retried after a lost reply re-applies the page's edits).
 * Call it once per tap; each run of the edit calls the returned function to get a maker that hands out the same ids in
 * the same order, so the retry builds the same rows as the first run and an add can see it already happened.
 */
export function replayIds(make: () => string): () => () => string {
  const made: string[] = [];
  return () => {
    let i = 0;
    return () => (made[i] ??= make()) && made[i++]!;
  };
}
