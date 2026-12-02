/**
 * Reviewed exceptions to the Light/Dark contrast scan (scan.test.ts). Key: `path from src: fg on bg`, exactly as the
 * failing test prints it. Add one only when the pair can't actually meet on screen (say, two conditional styles that
 * never apply together) and say why. Entries that no longer match fail the test, so the list stays honest; `pending`
 * entries are real bugs being fixed on another branch and may disappear without failing.
 */
export const CONTRAST_ALLOWLIST: ReadonlyArray<{ key: string; reason: string; pending?: true }> = [];
