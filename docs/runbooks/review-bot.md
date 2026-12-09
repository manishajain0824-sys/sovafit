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
   sudo sh -c "cd $D && bash $PWD/make-manifest.sh $D > MANIFEST.sha256 && chown root:wheel MANIFEST.sha256 && chmod 644 MANIFEST.sha256"
   cat $D/MANIFEST.sha256        # compare with `shasum -a 256` of the repo files; keep a copy in ~/sovafit-ops
   ```
   Never install `review-pr-test`, `reviewer-run-test`, `test/`.
7. Audit log append-only: `sudo -u sovasign touch /Users/sovasign/.sovafit/log/audit.log && sudo chflags sappnd /Users/sovasign/.sovafit/log/audit.log`.
8. sudoers (via `sudo visudo -f /etc/sudoers.d/sovafit-review`; replace `OWNER` with the owner's short user name):
   ```
   Defaults:OWNER env_reset
   OWNER ALL=(sovasign) NOPASSWD: /usr/local/libexec/sovafit-review/review-pr [1-9]*
   sovasign ALL=(sovareview) NOPASSWD: /usr/local/libexec/sovafit-review/reviewer-run /var/sovafit-review/work/pr*
   ```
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
- `claude -p` with `--setting-sources ""`, `--tools "Read,Grep,Glob"`, `--strict-mcp-config`, `--disable-slash-commands`,
  `--permission-mode dontAsk`, `--output-format json` exist in `claude --help` (2.1.332) but were **not run** (no login, no
  spend). Open: does an empty `--setting-sources` also skip user-level `CLAUDE.md`/memory in `~/.claude`? Is the JSON
  envelope field `.result`? Does `dontAsk` plus `--allowedTools` permit Read under `--add-dir` without prompting?
  `--bare` would be tighter but skips OAuth/keychain, so it cannot use the subscription login.
- The reviewer's findings are not carried anywhere (only the one-line verdict). A findings channel is a later decision.
- The real GitHub API shapes (tarball redirect, `Accept` types, bot `type=Bot`) are mocked from knowledge of the API.
- `sudo` argument matching, `chflags sappnd`, and file ownership checks only run against real root-owned files after install.
