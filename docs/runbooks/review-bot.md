# Review bot (Stage 0): install, recovery, key rotation

Status: **Stage 0 = code and tests only. Nothing here has been run for real.** No macOS user exists, no sudoers line, no
key, no GitHub App credentials. Design: `~/sovafit-ops/phase2b-plan-2026-12-10.md` sections 3-5. Everything below that
needs `sudo` or the GitHub UI is a **template for the owner**; commands are not to be run by Claude.

## What it is
`scripts/review-bot/` (bash + jq + openssl + curl, $0). Two privilege domains on one Mac:

| Domain | macOS user | Holds | Can do |
|---|---|---|---|
| signer | `sovasign` | App private key, state, audit log | mint 1 h tokens, read PRs, fetch the head, post the Review-Record. Never runs reviewer text or PR code |
| reviewer-runner | `sovareview` | Claude login only. **No key, no token** | read a read-only copy of the PR and answer one JSON line |

Flow for `review-pr <n>` (run as `sovasign`): validate digits, scrub env, integrity self-check, take global slot + per-PR
lock, mint token, read PR (open, base `main`, head in this repo), per-sha checks (replay, max 3), fetch the exact head
tarball itself, strip `.claude/`, `CLAUDE.md`, `.git*`, hooks, symlinks, hand `sovareview` a read-only workdir
(`src/`, `pr.diff`, `pr-meta.json`, rubric from **main**), run Claude there with cwd in an empty neutral dir and only
Read/Grep/Glob, parse exactly `{"verdict":"approve|fix-first","scope":"full|scoped|security"}`, re-read the PR head
(stale: refuse), then the signer builds `Review-Record: sha=<40hex> reviewer=<id> scope=<s> verdict=<v>` itself and posts.
Reviewer text is never pasted anywhere. Diffs touching `supabase/`, `.github/`, `.claude/`, `CLAUDE.md`, `SECURITY.md`,
`scripts/review-bot/` can only be approved with `scope=security`.

Exit codes: 0 posted, 10 replay, 11 verdict flip, 12 stale head, 13 max 3 reviews, 14 bad reviewer output, 15 base/PR
not eligible, 16 scope too low, 17 API or state error, 64 usage, 70 integrity/not configured, 75 busy.

## Tests (no credentials, no network)
`pnpm test:review-bot` (also part of `pnpm check`; skipped off macOS). Uses a local mock GitHub API, a throwaway RSA key and a
mock `claude`. Covers forged/injected reviewer output, look-alike authors, stale sha, replay, flip, max reviews, 10x
concurrent same PR (exactly 1 post), concurrent different PRs, global cap, bad args, env/PATH/BASH_ENV overrides, state-dir
symlink/TOCTOU, malicious `.claude`/hooks/CLAUDE.md/scripts (canary proves nothing executes), wrapper tamper detection,
token/key/JWT leak scan of logs, state and sampled `ps`.

## Install (TEMPLATE, owner only, after the owner says Stage 1 is ready)
1. Create the GitHub App `sovafit-reviewer` (Pull requests: read, Issues: write [comments], Contents: read; installed on this
   repo only). Note App id, installation id, and the numeric user id of the bot (`gh api /users/sovafit-reviewer%5Bbot%5D --jq .id`).
2. Users (standard, no GUI login, no shared group):
   `sudo sysadminctl -addUser sovasign -fullName "Sovafit signer" -home /Users/sovasign -password -` and the same for
   `sovareview`; `sudo chmod 700 /Users/sovasign /Users/sovareview`; hide from the login window.
3. As `sovareview` (interactive, once): `claude` login with the owner's subscription (confirm plan terms). Keep its
   `~/.claude` free of hooks, settings, CLAUDE.md and MCP config.
4. Key: `sudo -u sovasign mkdir -m 700 /Users/sovasign/.sovafit /Users/sovasign/.sovafit/log`; save the App `.pem` as
   `/Users/sovasign/.sovafit/app.pem`, `chmod 600`, owner `sovasign`. Delete the downloaded copy. The key never goes in
   the repo, a chat, or `sovareview`'s home.
5. Work area: `sudo mkdir -p /var/sovafit-review/work && sudo chown sovasign:staff /var/sovafit-review/work && sudo chmod 755 /var/sovafit-review/work`.
6. Install the wrapper from a clean checkout of a **reviewed, merged** `main`:
   ```
   D=/usr/local/libexec/sovafit-review
   sudo install -d -o root -g wheel -m 755 $D
   cd scripts/review-bot
   # edit config.prod.sh first: APP_ID, INSTALL_ID, BOT_ID (numbers). REPO is already set.
   sudo install -o root -g wheel -m 755 review-pr reviewer-run $D/
   sudo install -o root -g wheel -m 644 config.prod.sh lib.sh reviewer-lib.sh $D/
   # the claude binary: /usr/local/bin/claude must resolve (readlink -f) to a root-owned file whose parents are all root-owned
   # and not group/other-writable (reviewer-run checks this and exits 70 otherwise). A Homebrew/npm copy owned by the owner
   # fails on purpose: install a root-owned copy and point /usr/local/bin/claude at it.
   sudo sh -c "cd $D && bash $PWD/make-manifest.sh $D > MANIFEST.sha256 && chown root:wheel MANIFEST.sha256 && chmod 644 MANIFEST.sha256"
   cat $D/MANIFEST.sha256        # compare with `shasum -a 256` of the repo files; keep a copy in ~/sovafit-ops
   ```
   Never install `review-pr-test`, `reviewer-run-test`, `test/`.
7. Audit log append-only: `sudo -u sovasign touch /Users/sovasign/.sovafit/log/audit.log && sudo chflags sappnd /Users/sovasign/.sovafit/log/audit.log`.
8. sudoers (via `sudo visudo -f /etc/sudoers.d/sovafit-review`; replace `OWNER` with the owner's short user name):
   ```
   Defaults:OWNER env_reset, !env_keep, !setenv, always_set_home
   Defaults:sovasign env_reset, !env_keep, !setenv, always_set_home
   OWNER ALL=(sovasign) NOPASSWD: /usr/local/libexec/sovafit-review/review-pr [1-9]*
   sovasign ALL=(sovareview) NOPASSWD: /usr/local/libexec/sovafit-review/reviewer-run /var/sovafit-review/work/pr*
   ```
   `env_reset` with no `env_keep` means nothing from the caller (HOME, TMPDIR, PWD, LANG, PATH...) reaches the scripts;
   `always_set_home` sets HOME to the target user's home, and both scripts also hardcode HOME themselves
   (`/Users/sovasign`, `/Users/sovareview`) and unset every other variable. The signer refuses to run (exit 70) if its home
   holds `.jq`, `.curlrc`, `_curlrc` or `.netrc` (jq and curl read those); curl always runs with `-q`. Verify after install:
   `sudo -u sovasign env -i /usr/bin/env` shows only sudo's own variables, and `ls -A /Users/sovasign` has no dotfile config.
   sudoers wildcards are loose; the scripts re-validate their one argument (digits / a direct child of the work dir) themselves.
9. Smoke test with the owner's login: `sudo -u sovasign /usr/local/libexec/sovafit-review/review-pr 7` on a throwaway PR in
   Stage 1 only. Isolation checks (must all fail): `cat /Users/sovasign/.sovafit/app.pem`, `ls /Users/sovareview`,
   `touch /usr/local/libexec/sovafit-review/x`, `sudo -u sovasign /bin/ls`, `sudo -u sovasign .../review-pr 7 8`.

## Updating the wrapper
Change in a PR, review (security scope), merge, repeat step 6 from main, re-compare the manifest. Any edit on the Mac
without `sudo` fails the integrity check (exit 70) by design.

## Recovery
- Integrity check fails (exit 70): do not "fix" in place. Re-run step 6 from a clean checkout of `main`.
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
2. `sudo -u sovasign` replace `/Users/sovasign/.sovafit/app.pem` with the new file (`chmod 600`), securely delete the download.
3. Run one review on a throwaway PR to confirm the new key mints tokens.
4. GitHub App settings -> delete the old key. If the old key may have leaked: do step 4 first, accept a short outage, then 1-3.
5. No wrapper reinstall is needed (the key path is fixed; the key is not in the manifest).

## Not verified in Stage 0 (needs the owner's Mac and a real login)
- The reviewer's real login: with `env -i HOME=...` the real `claude -p` answered "Not logged in" (run under the owner's
  account with the scrubbed env). `sovareview` needs its own interactive `claude` login (install step 3); confirm that login
  survives `env -i PATH HOME LANG` as run by `reviewer-run`. Not tested (no second user, by design).
- `sudo` argument matching, `chflags sappnd`, root-owned integrity checks and the sudoers `Defaults` lines only run for real after install.
- The bot tests are macOS-only (BSD `stat`); on Linux CI they print a loud NOT RUN banner and are not a pass.

## Verified against the real tools (Stage 0, 9 Dec 2026, no credentials involved)
Real `claude` 2.1.332, run once from an empty directory with the exact reviewer flags (`-p --output-format json
--tools "Read,Grep,Glob" --allowedTools Read Grep Glob --permission-mode dontAsk --setting-sources "" --strict-mcp-config
--disable-slash-commands --no-session-persistence --add-dir <dir> --append-system-prompt ...`), under the owner's own login:
- Empty `--setting-sources` skipped the owner's global `~/.claude/CLAUDE.md` (the model reported no "Owner rule" instructions)
  and user settings/hooks (none showed up). Project hooks were not tested separately; the workdir has no `.claude` and the cwd is empty.
- The JSON envelope is `{"type":"result","is_error":false,"result":"<text>",...}`; `.result` is the text, as `reviewer-lib.sh` expects.
- `Read` under `--add-dir` with `dontAsk` + `--allowedTools` worked with no prompt and no permission denial.
- The model reported it has no Bash tool and no web tool.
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
characters and any line mentioning Review-Record, `sha=` or `verdict=` removed; 1500 characters max. The merge gate parses only
the Review-Record comment. Findings are never part of it and never posted for `approve`.
