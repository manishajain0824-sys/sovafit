// The Happy New Year greeting (approved drawing): once on the client's own 1 January, every year.

/** The year to greet, or null: today (the phone's calendar) must be 1 January and that year not greeted yet. */
export function newYearToShow(now: Date, shownYear: number | null): number | null {
  if (now.getMonth() !== 0 || now.getDate() !== 1) return null;
  const year = now.getFullYear();
  return shownYear === year ? null : year;
}

/** The greeting will not play now (shown in an earlier session, or not 1 January): nothing to wait for. */
export function greetingAlreadyDone(now: Date, shownYear: number | null): boolean {
  return newYearToShow(now, shownYear) === null;
}

/** The two lines under the owl. */
export function newYearLines(firstName: string | null): [string, string] {
  const name = firstName?.trim();
  return name ? ['Happy New Year,', name] : ['Happy', 'New Year!'];
}
