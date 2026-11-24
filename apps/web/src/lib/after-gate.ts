/**
 * Lets a page start its reads alongside the check that decides whether it shows at all (say, "is this one of the
 * coach's clients?") instead of after it, without changing what a failure does: the reads' error, if any, is held
 * back and only thrown when the page asks for the result, which it does after the check passed. So a page that is not
 * found is still "not found", never an error page caused by reads it would not have made.
 *
 *   const [client, overview] = await Promise.all([getClient(id), held(loadOverview(...))]);
 *   if (!client) notFound();
 *   const data = overview(); // throws the reads' error here, if there was one
 */
export function held<T>(work: Promise<T>): Promise<() => T> {
  return work.then(
    (value) => () => value,
    (error: unknown) => () => {
      throw error;
    },
  );
}
