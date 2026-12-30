// The line under "Sets" in the workout log that names the numbered sets planned to failure ("Sets 2 and 3: go to
// failure."). A set's number counts normal sets only: warm-ups ("W") and drops ("↓ Drop") have none, so they are
// never named here (a drop to failure keeps its own tag).

type SetLike = { setType: string; target: { toFailure: boolean } };

export type FailurePart = { text: string; bold: boolean };

/** The numbers (1-based, normal sets only) of the sets planned to failure, and how many numbered sets there are. */
function failureNumbers(sets: readonly SetLike[]): { numbers: number[]; numbered: number } {
  const numbers: number[] = [];
  let numbered = 0;
  for (const s of sets) {
    if (s.setType !== 'normal') continue;
    numbered += 1;
    if (s.target.toFailure) numbers.push(numbered);
  }
  return { numbers, numbered };
}

/** The line as pieces, the set numbers bold; null when no numbered set is planned to failure. */
export function failureSetsParts(sets: readonly SetLike[]): FailurePart[] | null {
  const { numbers, numbered } = failureNumbers(sets);
  if (numbers.length === 0) return null;
  const tail = ': go to failure.';
  if (numbers.length === numbered && numbered > 1) return [{ text: `All sets${tail}`, bold: false }];
  if (numbers.length === 1) {
    return [
      { text: 'Set ', bold: false },
      { text: String(numbers[0]), bold: true },
      { text: tail, bold: false },
    ];
  }
  const parts: FailurePart[] = [{ text: 'Sets ', bold: false }];
  numbers.forEach((n, i) => {
    if (i > 0) parts.push({ text: i === numbers.length - 1 ? ' and ' : ', ', bold: false });
    parts.push({ text: String(n), bold: true });
  });
  parts.push({ text: tail, bold: false });
  return parts;
}

/** The same line as plain text; null when no numbered set is planned to failure. */
export function failureSetsLine(sets: readonly SetLike[]): string | null {
  const parts = failureSetsParts(sets);
  return parts ? parts.map((p) => p.text).join('') : null;
}
