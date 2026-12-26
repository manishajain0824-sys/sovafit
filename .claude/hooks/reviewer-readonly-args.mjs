// Word-by-word check for reviewer-readonly-bash.sh: options that make a read-only git or gh command run another program.
// Reads the command on stdin; exit 0 = fine, exit 1 = blocked, with the reason on stdout. Anything unclear is blocked.
// The shell removes quotes and expands words before git sees them, so the raw text can't be searched for option names.

/** The words git would get. Throws on anything the shell would expand to something this file can't see. */
function words(text) {
  const out = [];
  let word = null;
  let quote = '';
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    const next = text[i + 1];
    if (quote === "'") {
      if (c === "'") quote = '';
      else word += c;
      continue;
    }
    // A lone $ (end of a search pattern) is plain text; any other one is a variable or a $'..' string.
    if (c === '$' && next !== undefined && !/[\s"]/.test(next)) throw new Error('variables are not allowed');
    if (c === '\\') {
      if (next === undefined) throw new Error('a trailing backslash is not allowed');
      if (quote && !'$`"\\'.includes(next)) word += c;
      word = (word ?? '') + next;
      i += 1;
      continue;
    }
    if (quote) {
      if (c === '"') quote = '';
      else word += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      word ??= '';
      continue;
    }
    if (/\s/.test(c)) {
      if (word !== null) out.push(word);
      word = null;
      continue;
    }
    // zsh runs code in glob qualifiers, *(e:..:), and {a,b} makes new words.
    if (c === '(' || c === ')') throw new Error('put brackets in quotes');
    if (c === '{' && /^\{[^}]*(,|\.\.)/.test(text.slice(i))) throw new Error('put {a,b} in quotes');
    // A word that starts with a wildcard can turn into a file name that looks like an option.
    if (word === null && /[*?[]/.test(c)) throw new Error('put wildcards in quotes');
    word = (word ?? '') + c;
  }
  if (quote) throw new Error('a quote is not closed');
  if (word !== null) out.push(word);
  return out;
}

const FETCH_OPTION = /^(-q|-v|-p|-t|-f|-n|--quiet|--verbose|--prune|--tags|--no-tags|--force|--dry-run|--unshallow|--depth=\d+)$/;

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
    if (sub === 'fetch') {
      const option = rest.find((w) => w.startsWith('-') && !FETCH_OPTION.test(w));
      if (option !== undefined) return `git fetch ${option.split('=')[0]} is not allowed`;
      const remote = rest.find((w) => !w.startsWith('-'));
      if (remote !== undefined && remote !== 'origin') return 'git fetch only from origin';
    }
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
