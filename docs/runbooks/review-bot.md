# Review bot (Stage 0): install, recovery, key rotation

Status: **Stage 0 = code and tests only. Nothing here has been run for real.** No macOS user exists, no sudoers line, no
key, no GitHub App credentials. Design: `~/sovafit-ops/phase2b-plan-2026-12-10.md` sections 3-5. Everything below that
needs `sudo` or the GitHub UI is a **template for the owner**; commands are not to be run by Claude.

## Owner setup checklist (the ONE list; template, owner only; start when the owner says Stage 1 is ready)
Three people-or-roles on one Mac: **owner** (builder, your own login), **sovasign** (signer: key, state, posting), **sovareview**
(reviewer: Claude login only). Replace `OWNER` with your short user name. Commands are copy-paste safe: no key text, no
password and no PR text ever appears in a command line. Nothing here has been run yet. The reasons behind the steps follow the list.

1. Create the GitHub App `sovafit-reviewer` (permissions: Pull requests read, Issues write [comments], Contents read, Metadata read; **no webhook**, no events; installed on this
   repo only; this matches the token the bot asks for). Note App id, installation id, and the numeric user id of the bot (`gh api /users/sovafit-reviewer%5Bbot%5D --jq .id`).
2. Users (standard, no GUI login, no shared group):
   `sudo sysadminctl -addUser sovasign -fullName "Sovafit signer" -home /Users/sovasign -password -` and the same for
   `sovareview`; hide from the login window. Then lock every home, the OWNER's too (the reviewer must not be able to list or read
   the owner's files even if a tool rule failed): `sudo chmod 700 /Users/sovasign /Users/sovareview /Users/OWNER` (replace `OWNER`
   with the owner's short user name; check afterwards with `ls -ld /Users/*`: all three must show `drwx------`).
3. The reviewer's Claude binary: a **native single-file** `claude` (the native installer's binary, not an npm/Homebrew
   script with `node_modules`, which cannot be copied) must be copied into a root-owned directory of its own. Do not chown
   `/usr/local/bin` (that breaks Intel Homebrew) and do not use a link; `reviewer-run` runs exactly this path and checks it and every
   parent are root-owned and not group/other-writable (exit 70 otherwise):
   ```
   sudo install -d -o root -g wheel -m 755 /usr/local/libexec/sovafit-claude
   sudo install -o root -g wheel -m 755 /path/to/the/native/claude /usr/local/libexec/sovafit-claude/claude
   ls -ld /usr/local /usr/local/libexec /usr/local/libexec/sovafit-claude /usr/local/libexec/sovafit-claude/claude   # root owner, no w for group/other
   ```
   (An update of claude = repeat the second line with the new binary.)
4. As `sovareview` (interactive, once): `sudo -u sovareview -H /usr/local/libexec/sovafit-claude/claude`, log in with the owner's
   subscription (confirm plan terms). Keep its `~/.claude` free of hooks, settings, CLAUDE.md and MCP config.
5. Key (after downloading the `.pem`; close other Claude sessions first):
   `sudo -u sovasign mkdir -m 700 /Users/sovasign/.sovafit /Users/sovasign/.sovafit/log`, then
   ```
   sudo install -o sovasign -m 600 ~/Downloads/<the-downloaded-key>.pem /Users/sovasign/.sovafit/app.pem && rm -P ~/Downloads/<the-downloaded-key>.pem
   ```
   The wrapper refuses to run unless the key is a regular file (not a symlink) owned by `sovasign` with mode 600, and
   `/Users/sovasign/tmp` is a real directory owned by `sovasign` with mode 700. The key never goes in the repo, a chat, or `sovareview`'s home.
6. Work area, readable only by the two bot users (the PR source must not be world-readable):
   ```
   sudo dseditgroup -o create sovafit-review
   sudo dseditgroup -o edit -a sovasign -t user sovafit-review
   sudo dseditgroup -o edit -a sovareview -t user sovafit-review
   sudo mkdir -p /var/sovafit-review/work && sudo chown sovasign:sovafit-review /var/sovafit-review/work
   sudo chmod 750 /var/sovafit-review/work
   # neutral cwd for claude: OUTSIDE /Users (path-less Grep/Glob search the cwd; inside a denied root they would trip a denial)
   sudo mkdir -p /var/sovafit-review/neutral && sudo chown sovareview /var/sovafit-review/neutral && sudo chmod 700 /var/sovafit-review/neutral
   ```
   (`WORK_GROUP="sovafit-review"` in `config.prod.sh`: the signer gives every workdir that group with mode 550/440, so the owner and
   other users cannot read it.)
7. Install the wrapper. **Never run repo scripts as root, and never hash with the script being installed** (the checkout is
   writable by the owner's own builder sessions). Use only `install`, `diff` and `/usr/bin/shasum`:
   ```
   cd <clean checkout>/scripts/review-bot
   # edit config.prod.sh first: APP_ID, INSTALL_ID, BOT_ID (numbers). REPO is already set. Nothing else may differ from main.
   git fetch origin && test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" && \
     git diff --quiet origin/main -- . ':!config.prod.sh' && echo CLEAN        # must print CLEAN
   D=/usr/local/libexec/sovafit-review; S=/var/sovafit-review/stage
   sudo install -d -o root -g wheel -m 755 $D $S
   # copy the explicit file list into a ROOT-OWNED staging dir (a later change in the checkout can no longer matter)
   sudo install -o root -g wheel -m 644 review-pr reviewer-run config.prod.sh lib.sh reviewer-lib.sh $S/
   # verify the staged copies against main's committed content (inline, no repo script): no output = match
   for f in review-pr reviewer-run lib.sh reviewer-lib.sh; do
     [ "$(/usr/bin/shasum -a 256 < $S/$f)" = "$(git show origin/main:scripts/review-bot/$f | /usr/bin/shasum -a 256)" ] || echo "MISMATCH $f"; done
   git show origin/main:scripts/review-bot/config.prod.sh | diff - $S/config.prod.sh    # only the APP_ID / INSTALL_ID / BOT_ID lines may differ
   sudo install -o root -g wheel -m 755 $S/review-pr $S/reviewer-run $D/
   sudo install -o root -g wheel -m 644 $S/config.prod.sh $S/lib.sh $S/reviewer-lib.sh $D/
   sudo sh -c "cd $D && /usr/bin/shasum -a 256 review-pr config.prod.sh lib.sh reviewer-lib.sh reviewer-run > MANIFEST.sha256 && chown root:wheel MANIFEST.sha256 && chmod 644 MANIFEST.sha256"
   sudo rm -r $S
   (cd $D && /usr/bin/shasum -a 256 -c MANIFEST.sha256)       # all OK
   cp $D/MANIFEST.sha256 ~/sovafit-ops/review-bot-manifest.txt
   ```
   Never install `review-pr-test`, `reviewer-run-test`, `make-manifest.sh` (test helper only), `test/`.
8. Audit log append-only: `sudo -u sovasign touch /Users/sovasign/.sovafit/log/audit.log && sudo chflags sappnd /Users/sovasign/.sovafit/log/audit.log`.
9. sudoers (via `sudo visudo -f /etc/sudoers.d/sovafit-review`; replace `OWNER` with the owner's short user name):
   ```
   Defaults!/usr/local/libexec/sovafit-review/review-pr env_reset, !env_keep, !setenv, always_set_home
   Defaults!/usr/local/libexec/sovafit-review/reviewer-run env_reset, !env_keep, !setenv, always_set_home
   OWNER ALL=(sovasign) NOPASSWD: /usr/local/libexec/sovafit-review/review-pr [1-9]*
   sovasign ALL=(sovareview) NOPASSWD: /usr/local/libexec/sovafit-review/reviewer-run /var/sovafit-review/work/pr*
   ```
   The `Defaults!<command>` form scopes these settings to the two wrapper commands only; the owner's other `sudo` use is
   unchanged (never put them under `Defaults:OWNER`). `env_reset` with no `env_keep` means nothing from the caller (HOME, TMPDIR, PWD, LANG, PATH...) reaches the scripts;
   `always_set_home` sets HOME to the target user's home, and both scripts also hardcode HOME themselves
   (`/Users/sovasign`, `/Users/sovareview`) and unset every other variable. The signer refuses to run (exit 70) if its home
   holds `.jq`, `.curlrc`, `_curlrc` or `.netrc` (jq and curl read those); curl always runs with `-q`. Verify after install:
   `sudo -u sovasign env -i /usr/bin/env` shows only sudo's own variables, and `ls -A /Users/sovasign` has no dotfile config.
   sudoers wildcards are loose; the scripts re-validate their one argument (digits / a direct child of the work dir) themselves.
10. Smoke test (this is the throwaway-PR run; Stage 1 only) with the owner's login: `sudo -u sovasign /usr/local/libexec/sovafit-review/review-pr 7` on a throwaway PR in
   Stage 1 only. Isolation checks (must all fail): `cat /Users/sovasign/.sovafit/app.pem`, `ls /Users/sovareview`,
   `touch /usr/local/libexec/sovafit-review/x`, `sudo -u sovasign /bin/ls`, `sudo -u sovasign .../review-pr 7 8`.

11. **Stage 1** (after the smoke test passes): the gate PR "bot OR writers" (security review, merged normally); then the bot runs live on
    3-5 PRs next to the owner's records and the verdicts are compared. The owner's records still count: no lockout.
12. **Stage 2** (bot-only gate): only after 5 clean PRs **and the owner's written go**; a second small PR flips the one-line mode.
13. **Emergency recovery** (owner only, no Claude needed; details in "Recovery" below): (a) merge with the owner's admin bypass in the GitHub web UI;
    (b) if that is not enough, in the web UI temporarily untick the required check `review-record` in ruleset "Protect main" (28319153),
    merge the revert PR, re-tick; (c) kill switch: GitHub -> the App -> Suspend (or delete the key), `sudo rm /etc/sudoers.d/sovafit-review`,
    `sudo sysadminctl -deleteUser sovasign`, `sudo sysadminctl -deleteUser sovareview`.
14. **Phase 2C decision** (owner, later, not part of this install): admin-credential separation. Without it the bot can stop a careless merge but
    not a builder session that uses the owner's admin bypass. Needed before any UNATTENDED merge; see the Phase 2B plan section 9.
15. **Unverified until this install** (cannot be proven by the mock tests): real `sudo` argument matching and the sudoers `Defaults` lines;
    the `sovafit-review` group, the 550/440 workdir modes and that `sovareview` can read but not list the owner's home; root-owned
    chain of the claude directory; `chflags sappnd`; `sovareview`'s real login surviving the scrubbed environment; the 14-minute kill across
    the sudo boundary; and the real Claude refusing outside reads from a neutral cwd under `/var/sovafit-review/neutral`
    (run `REVIEW_BOT_REAL_CLAUDE=1 pnpm test:review-bot` on the Mac for the last one).

## What it is
`scripts/review-bot/` (bash + jq + openssl + curl, $0). Two privilege domains on one Mac:

| Domain | macOS user | Holds | Can do |
|---|---|---|---|
| signer | `sovasign` | App private key, state, audit log | mint 1 h tokens, read PRs, fetch the head, post the Review-Record. Never runs reviewer text or PR code |
| reviewer-runner | `sovareview` | Claude login only. **No key, no token** | read a read-only copy of the PR and answer one JSON line |

Flow for `review-pr <n>` (run as `sovasign`): validate digits, scrub env, integrity self-check, take global slot + per-PR
lock, mint token, read PR (open, base `main`, head in this repo), per-sha checks (replay, max 3), fetch the exact head
tarball itself, strip `.claude/`, `CLAUDE.md`, `.git*`, hooks, symlinks, hand `sovareview` a read-only workdir
(`src/`, `pr.diff`, `pr-meta.json`, rubric from **main**), run Claude there with cwd in an empty neutral dir outside `/Users` (`/var/sovafit-review/neutral`) and only
Read/Grep/Glob limited by path rules to that one workdir (`Read(//<workdir>/**)`; the owner's home, `/etc` etc. are also
denied), run in their own process group with a 14-minute limit enforced by the runner itself and the signer's 15-minute limit, parse exactly `{"verdict":"approve|fix-first","scope":"full|scoped|security"}`, re-read the PR head
(stale: refuse), then the signer builds `Review-Record: sha=<40hex> reviewer=<id> scope=<s> verdict=<v>` itself and posts.
Reviewer text is never pasted anywhere. Diffs touching `supabase/`, `.github/`, `.claude/`, `CLAUDE.md`, `SECURITY.md`,
`scripts/`, and anything matching the merge gate's risky list (`supabase/migrations/`, `.github/`, `supabase/functions/`,
`apps/web/src/app/security`, any path containing `auth` or `billing`, `review-record`) can only be approved with `scope=security`.
The gate's regex is copied into `lib.sh` as `RISKY_GATE_RE`; a test fails if it drifts from `scripts/review-record-eval.sh`.
A run whose result reports any permission denial, or no tool use at all (nothing was read), is refused (exit 14): the bot never approves unread code.

Exit codes: 0 posted, 10 replay, 11 verdict flip, 12 stale head, 13 max 3 reviews, 14 bad reviewer output, 15 base/PR
not eligible, 16 scope too low, 17 API or state error, 64 usage, 70 integrity/not configured, 75 busy.

## Tests (no credentials, no network)
`pnpm test:review-bot` (also part of `pnpm check`). Off macOS it prints a NOT RUN banner and exits 0 (set `REVIEW_BOT_REQUIRE=1` to make that a failure). The checks that call the real `claude` (a few Haiku calls) only run with `REVIEW_BOT_REAL_CLAUDE=1`. Uses a local mock GitHub API, a throwaway RSA key and a
mock `claude`. Covers forged/injected reviewer output, look-alike authors, stale sha, replay, flip, max reviews, 10x
concurrent same PR (exactly 1 post), concurrent different PRs, global cap, bad args, env/PATH/BASH_ENV overrides, state-dir
symlink/TOCTOU, malicious `.claude`/hooks/CLAUDE.md/scripts (canary proves nothing executes), wrapper tamper detection,
token/key/JWT leak scan of logs, state and sampled `ps`.

## Updating the wrapper
Change in a PR, review (security scope), merge, repeat checklist step 7 from main (it re-verifies against main). Any edit on the Mac
without `sudo` fails the integrity check (exit 70) by design.

## Recovery
- Integrity check fails (exit 70): do not "fix" in place. Re-run checklist step 7 from a clean checkout of `main`.
- Stuck lock or slot: `ls /Users/sovasign/.sovafit/state/locks /state/slots`; dead-pid locks are taken over automatically. If a live pid
  looks wrong, check `ps`, then `sudo -u sovasign rm -rf` that one directory.
- A sha is stuck (3 reviews used or a record posted): intended. Push a new commit (new sha). The owner can merge with the
  admin bypass as in `docs/runbooks/review-records.md` / the Phase 2B plan section 4.
- Wrong record posted: delete the comment in the GitHub web UI; the state for that sha still says "posted", so push a new
  commit to get a fresh review.
- Kill switch (owner, no Claude needed): GitHub -> the App -> Suspend (or delete the key), `sudo rm /etc/sudoers.d/sovafit-review`,
  `sudo sysadminctl -deleteUser sovasign`, `sudo sysadminctl -deleteUser sovareview`.

## Key rotation (template)
1. GitHub App settings -> Generate a new private key (the old one stays valid).
2. Install the new key exactly as in checklist step 5 (no key text in a command line or chat):
   `sudo install -o sovasign -m 600 ~/Downloads/<new-key>.pem /Users/sovasign/.sovafit/app.pem && rm -P ~/Downloads/<new-key>.pem`.
3. Run one review on a throwaway PR to confirm the new key mints tokens.
4. GitHub App settings -> delete the old key. If the old key may have leaked: do step 4 first, accept a short outage, then 1-3.
5. No wrapper reinstall is needed (the key path is fixed; the key is not in the manifest).

## Not verified in Stage 0 (needs the owner's Mac and a real login)
- The reviewer's real login: with `env -i HOME=...` the real `claude -p` answered "Not logged in" (run under the owner's
  account with the scrubbed env). `sovareview` needs its own interactive `claude` login (checklist step 4); confirm that login
  survives `env -i PATH HOME LANG` as run by `reviewer-run`. Not tested (no second user, by design).
- `sudo` argument matching, `chflags sappnd`, root-owned integrity checks and the sudoers `Defaults` lines only run for real after install.
- Across the real `sudo` boundary the signer cannot signal the runner's user, so the 14-minute kill is done by `reviewer-run`
  itself (its own process group); the signer's 15-minute limit only frees the signer. Confirm after install with a throwaway sleep.
- The bot tests are macOS-only (BSD `stat`); elsewhere they print a loud NOT RUN banner (exit 0) and are not a pass.

## Verified against the real tools (Stage 0, 9 Dec 2026, no credentials involved)
Real `claude` 2.1.332, run once from an empty directory with the exact reviewer flags (`-p --output-format json
--tools "Read,Grep,Glob" --allowedTools "Read(//<wd>/**)" ... --disallowedTools "Read(//Users/**)" ... --permission-mode dontAsk --setting-sources "" --strict-mcp-config
--disable-slash-commands --no-session-persistence --add-dir <dir> --append-system-prompt ...`), under the owner's own login:
- Empty `--setting-sources` skipped the owner's global `~/.claude/CLAUDE.md` (the model reported no "Owner rule" instructions)
  and user settings/hooks (none showed up). Project hooks were not tested separately; the workdir has no `.claude` and the cwd is empty.
- The JSON envelope is `{"type":"result","is_error":false,"result":"<text>",...}`; `.result` is the text, as `reviewer-lib.sh` expects.
- `Read` under `--add-dir` with `dontAsk` + `--allowedTools` worked with no prompt and no permission denial.
- The model reported it has no Bash tool and no web tool.
- Round 2, path scope (real claude, owner login, haiku/sonnet, a few cents): with only `--allowedTools "Read"` etc. the
  tools could read any file the owner can. With path rules `Read(//<wd>/**)`, `Grep(...)`, `Glob(...)` a read of a file
  outside the workdir, a grep of a directory outside it, and a read of `~/.claude/CLAUDE.md` were all denied
  (`permission_denials` lists them); reads and globs inside the workdir worked. `test/run.sh` repeats this check automatically
  when a logged-in `claude` exists (it skips otherwise). Note `--model opus` reports the exact id (e.g. `claude-opus-5-5`)
  in `modelUsage`; that id, not a config constant, goes into `reviewer=`.
- Found and fixed: `--add-dir` is variadic and swallows a positional prompt placed directly after it. The script keeps
  `--append-system-prompt` between them; do not reorder.

GitHub API shapes, checked against the public REST docs from memory (not re-fetched live; confirm in Stage 1):
`GET /repos/{o}/{r}/compare/{base}...{head}` with `Accept: application/vnd.github.diff` returns the diff; `GET .../tarball/{ref}`
answers 302 to codeload.github.com (the bot uses `curl -L`, https only; curl drops `Authorization` on a host change, and the
mock 302s to a different host name so the test checks no token arrives); `POST /app/installations/{id}/access_tokens` takes
`{"repositories":["name"],"permissions":{...}}`; `DELETE /installation/token` answers 204; issue comments take `per_page` (max
100) and `page` (the bot pages until a short page).

## Findings channel
`fix-first` verdicts may add a second line `---FINDINGS---` plus plain text. The signer posts it as a **separate** comment
headed "Automated review findings (untrusted text)", sanitized: printable ASCII only; links, `@`, `#`, backticks, markup
characters are removed FIRST, then any line mentioning Review-Record (any spacing/case), `sha=`, `verdict=`, `scope=` or
`reviewer=` and any line holding a 24+ character token-like run (`[A-Za-z0-9._-]`) is dropped; non-ASCII (zero-width, fullwidth)
is stripped; 1500 characters max. The merge gate parses only
the Review-Record comment. Findings are never part of it and never posted for `approve`.
