// Word-by-word check for reviewer-readonly-bash.sh: options that make a read-only git or gh command run another program.
// Reads the command on stdin; exit 0 = fine, exit 1 = blocked, with the reason on stdout. Anything unclear is blocked.
// The shell removes quotes and expands words before git sees them, so the raw text can't be searched for option names.

/**
 * The words git would get. Outside quotes only plain characters pass, so the shell has nothing left to expand and these
 * words are exactly the shell's (reviewer-hook.unit.test.ts compares them with real bash and zsh). Everything else throws.
 */
function words(text) {
  const out = [];
  let word = null; // null = between words; '' = a word that is empty so far
  let quote = '';
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    const next = text[i + 1];
    if (quote) {
      if (c === quote) quote = '';
      else if (quote === '"' && c === '$' && !/[ "]/.test(next ?? '')) throw new Error('variables are not allowed');
      else if (quote === '"' && c === '\\' && next !== undefined && '$`"\\'.includes(next)) {
        word += next;
        i += 1;
      } else word += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      word ??= '';
      continue;
    }
    if (c === ' ' || c === '\t') {
      if (word !== null) out.push(word);
      word = null;
      continue;
    }
    const before = word ?? '';
    if (/[\w./,:+@%-]/.test(c)) word = before + c;
    else if (c === '=' && before) word = before + c; // zsh turns =ls into a path
    else if (c === '~' && /^[^-].*[\w^~}]$|^\w$/.test(before)) word = before + c; // HEAD~2, not a home folder
    // Wildcards can become file names (^ too, with zsh's extended patterns). A word that starts with a dash must not
    // have them, or a file's name could turn into an option.
    else if (/[*?^]/.test(c) && before && !before.startsWith('-')) word = before + c;
    else if (c === '{' && /[\^@]$/.test(before)) {
      const braces = /^\{[\w:/-]*\}/.exec(text.slice(i, i + 200)); // HEAD^{tree}, stash@{1}: no comma or dots, so one word
      if (!braces) throw new Error('put braces in quotes');
      word = before + braces[0];
      i += braces[0].length - 1;
    } else throw new Error('put special characters in quotes');
  }
  if (quote) throw new Error('a quote is not closed');
  if (word !== null) out.push(word);
  return out;
}

const FETCH_OPTION = /^(-q|-v|-n|--quiet|--verbose|--no-tags|--dry-run)$/;
const PRUNE = /^(-p|--prune)$/;
// Fetching may write one kind of ref: a pull request's own, next to origin's branches. Local branches and the bases
// that reviews compare against belong to every session in this repository.
// + (take a force-pushed branch as it is now) only for that ref, so a review never reads an older version of the PR.
// `tag <name>` would write a local tag.
const REFSPEC = /^(?!tag$)([\w./-]+|\+?[\w./-]+:refs\/remotes\/origin\/pr[-/]?\d+)$/;

function fetchProblem(rest) {
  const refs = rest.filter((w) => !w.startsWith('-'));
  const option = rest.find((w) => w.startsWith('-') && !FETCH_OPTION.test(w) && !PRUNE.test(w));
  if (option !== undefined) return `git fetch ${option.split('=')[0]} is not allowed`;
  if (refs.length && refs[0] !== 'origin') return 'git fetch only from origin';
  if (refs.length > 1 && rest.some((w) => PRUNE.test(w))) return 'git fetch --prune only without branch names';
  if (!refs.slice(1).every((w) => REFSPEC.test(w))) return 'git fetch may only write refs/remotes/origin/pr<number>';
  return null;
}

/** Short options can be joined (-nO) and take their value in the same word (-O<program>). */
function hasShort(word, letter, takesValue) {
  if (!/^-[^-]/.test(word)) return false;
  for (const c of word.slice(1)) {
    if (c === letter) return true;
    if (takesValue.includes(c)) return false;
  }
  return false;
}

function problem([prog, sub, ...rest]) {
  if (prog === 'git') {
    // git accepts shortened long options, so these match every spelling from the shortest one up. `--` does not end the
    // check: after an option that takes a value (`-e --`) git reads on.
    if (rest.some((w) => /^--(ou|ext|textc)/.test(w))) return 'options that write files or run programs are not allowed';
    if (sub === 'grep' && rest.some((w) => /^--op/.test(w) || hasShort(w, 'O', 'efABCm'))) {
      return 'git grep can not open its results in a program';
    }
    if (sub === 'fetch') return fetchProblem(rest);
  }
  if (prog === 'gh') {
    const listRuns = sub === 'run' && rest[0] === 'list'; // there -w is --workflow
    if (rest.some((w) => /^--web(=|$)/.test(w) || (!listRuns && hasShort(w, 'w', 'RqtTLBHSAalsbje')))) {
      return 'opening a browser is not allowed';
    }
  }
  return null;
}

let text = '';
for await (const chunk of process.stdin) text += chunk;
if (process.argv[2] === '--words') {
  // For the test: a JSON list of commands in, the words of each out (null = refused).
  const split = (command) => {
    try {
      return words(command);
    } catch {
      return null;
    }
  };
  process.stdout.write(JSON.stringify(JSON.parse(text).map(split)));
} else {
  let reason;
  try {
    reason = problem(words(text));
  } catch (e) {
    reason = e.message;
  }
  if (reason) {
    process.stdout.write(reason);
    process.exitCode = 1;
  }
}
