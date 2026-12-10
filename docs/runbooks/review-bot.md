# Review bot (Stage 0): install, recovery, key rotation

Status: **Stage 0 = code and tests only. Nothing here has been run for real.** No macOS user exists, no sudoers line, no
key, no GitHub App credentials. Design: `~/sovafit-ops/phase2b-plan-2026-12-10.md` sections 3-5. Everything below that
needs `sudo` or the GitHub UI is a **template for the owner**; commands are not to be run by Claude.

## Owner setup checklist (the ONE list; template, owner only; start when the owner says Stage 1 is ready)
Written for this Mac: owner and admin `manishajain` (home `/Users/manishajain`, repo `~/sovafit`), arm64, macOS 27.2.1; no `sova*` users exist yet.
Three roles: **owner** (builder, your login), **sovasign** (signer: key, state, posting), **sovareview** (reviewer: Claude login only).
Nothing here has been run. Claude must not run any of it.

**Rules for every block (fail closed):**
- One command or one script per fenced block, and every script runs as `bash -euo pipefail` (any failed command or comparison aborts it with a non-zero exit).
- A block ends with a line `OK-<name>`. If it prints anything else, exits non-zero, or prints `STOP`, **stop there**: do not run the next block, do not
  "continue anyway", do not hand-edit around it. Fix the cause and re-run the same block, or go to "Recovery" below. Nothing proceeds after a mismatch.
- Every block is fed to `bash` on **stdin**, so any command that reads stdin would swallow the rest of the block: each such command (`claude`, the probes, `gh pr create`) has `</dev/null`. If you add a command to a block, give it `</dev/null` too.
- No key, token or password is ever in a command line, a file name, the shell history or a chat. Passwords are typed at the prompt only.
- `sudo` asks for your admin password; type it at the prompt. **Close all Claude sessions (and any builder terminals) before step 1 and keep them closed through step 10**: a running session could change the checkout, the Downloads key or your shell between checks.

### 1. Trusted source: verify the exact `main` commit against GitHub, then check it out clean
Start only after PR #306 is merged. First print the commit your Mac thinks `main` is:
```
GIT_NO_REPLACE_OBJECTS=1 /usr/bin/git -C ~/sovafit fetch origin && GIT_NO_REPLACE_OBJECTS=1 /usr/bin/git -C ~/sovafit rev-parse origin/main
```
In Safari open `https://github.com/manishajain0824-sys/sovafit/commits/main`, click the copy-full-SHA button of the **top** commit (the #306 merge or a later reviewed one),
and compare it with the line above, all 40 characters. Then paste that sha into `EXPECT=` and run:
```
bash -euo pipefail <<'EOF'
EXPECT=PASTE_THE_40_HEX_SHA_FROM_SAFARI_HERE
export GIT_NO_REPLACE_OBJECTS=1; git() { /usr/bin/git "$@"; }
[ "${#EXPECT}" -eq 40 ] || { echo "STOP: EXPECT must be 40 characters"; exit 1; }
case "$EXPECT" in *[!0-9a-f]*) echo "STOP: EXPECT must be lowercase hex"; exit 1;; esac
git -C ~/sovafit fetch --quiet origin
[ "$(git -C ~/sovafit rev-parse origin/main)" = "$EXPECT" ] || { echo "STOP: origin/main is not the sha GitHub shows"; exit 1; }
[ ! -e ~/sovafit-install ] || { echo "STOP: ~/sovafit-install exists; remove it with: git -C ~/sovafit worktree remove --force ~/sovafit-install"; exit 1; }
git -C ~/sovafit worktree add --detach ~/sovafit-install "$EXPECT"
[ "$(git -C ~/sovafit-install rev-parse HEAD)" = "$EXPECT" ] || { echo "STOP: checkout HEAD differs"; exit 1; }
git -C ~/sovafit-install diff --quiet "$EXPECT" -- scripts/review-bot || { echo "STOP: scripts/review-bot differs from main"; exit 1; }
[ -z "$(git -C ~/sovafit-install status --porcelain)" ] || { echo "STOP: checkout not clean"; exit 1; }
echo "OK-trusted-source $EXPECT"
EOF
```

### 2. GitHub App (web UI; no key yet)
Create the App `sovafit-reviewer`: permissions Pull requests **write** (needed to post the PR comment: GitHub answers 403 to Issues write + Pull requests read, rest-api-description#6994), Issues **read**, Contents **read**, Checks **read** (the autotrigger reads check runs), Metadata **read**; **no webhook**, no events; installed on this repo only
(this matches the token the bot asks for). Note the App id and installation id. Do **not** generate or download a private key yet (step 10). Then read the bot's numeric user id:
```
gh api '/users/sovafit-reviewer%5Bbot%5D' --jq .id
```

### 3. The two users
Create the signer (it prompts for a new password for the account; type it, nothing goes in the command):
```
sudo sysadminctl -addUser sovasign -fullName "Sovafit signer" -home /Users/sovasign -password -
```
Create the reviewer the same way:
```
sudo sysadminctl -addUser sovareview -fullName "Sovafit reviewer" -home /Users/sovareview -password -
```
Hide both, lock the homes (yours too: the reviewer must not be able to list or read your files even if a tool rule failed), and check:
```
bash -euo pipefail <<'EOF'
[ -d ~/sovafit-ops ] || { echo "STOP: ~/sovafit-ops missing"; exit 1; }
[ -e ~/sovafit-ops/review-bot-home-mode-before.txt ] || stat -f '%Lp' /Users/manishajain > ~/sovafit-ops/review-bot-home-mode-before.txt   # remembered so the kill switch can restore it
sudo dscl . -create /Users/sovasign IsHidden 1
sudo dscl . -create /Users/sovareview IsHidden 1
sudo chmod 700 /Users/sovasign /Users/sovareview /Users/manishajain
for h in /Users/sovasign /Users/sovareview /Users/manishajain; do
  [ "$(stat -f '%Sp' "$h")" = "drwx------" ] || { echo "STOP: $h is $(stat -f '%Sp' "$h"), want drwx------"; exit 1; }
done
echo "OK-users"
EOF
```
(`/Users/parvjain` is another person's home and is not touched here; if it is readable by others, that is that person's decision. The reviewer's path rules deny all of `/Users/**` anyway.)

### 4. Groups and directories (before anything runs as `sovareview`)
Creates the group, the work area, the **neutral directory** the reviewer's Claude runs in, a root-only staging directory, and the signer's own directories
(`/Users/sovasign/.sovafit` + `log`, and the signer's **`/Users/sovasign/tmp`**: the signer requires it to be a real directory owned by `sovasign`, mode 700, and refuses to run otherwise).
`/private/var/sovafit-review` is root-owned so nobody but root can swap its children; the neutral directory lies outside `/Users` on purpose (a path-less Grep/Glob searches the cwd, and inside a denied root it would trip a denial).
```
bash -euo pipefail <<'EOF'
sudo dseditgroup -o create sovafit-review
sudo dseditgroup -o edit -a sovasign -t user sovafit-review
sudo dseditgroup -o edit -a sovareview -t user sovafit-review
R=/private/var/sovafit-review
sudo install -d -o root -g wheel -m 755 "$R"
sudo install -d -o sovasign -g sovafit-review -m 750 "$R/work"
sudo install -d -o sovareview -g staff -m 700 "$R/neutral"
sudo install -d -o root -g wheel -m 700 "$R/stage"
sudo install -d -o sovasign -g staff -m 700 /Users/sovasign/.sovafit /Users/sovasign/.sovafit/log /Users/sovasign/tmp
chk() { got=$(sudo stat -f '%Sp %Su:%Sg' "$1") || got=MISSING; [ "$got" = "$2" ] || { echo "STOP: $1 is '$got', want '$2'"; exit 1; }; }
chk "$R" "drwxr-xr-x root:wheel"
chk "$R/work" "drwxr-x--- sovasign:sovafit-review"
chk "$R/neutral" "drwx------ sovareview:staff"
chk "$R/stage" "drwx------ root:wheel"
chk /Users/sovasign/.sovafit "drwx------ sovasign:staff"
chk /Users/sovasign/.sovafit/log "drwx------ sovasign:staff"
chk /Users/sovasign/tmp "drwx------ sovasign:staff"
echo "OK-directories"
EOF
```
(`dseditgroup -o create` fails if the group already exists: that is a STOP, check `dscl . -read /Groups/sovafit-review` instead of forcing it.)

### 5. The reviewer's Claude binary (root-owned copy)
`/opt/homebrew/bin/claude` is a link into `/opt/homebrew/Caskroom/claude-code/2.1.332/claude`, a single native arm64 file in a directory **you** can write, so it can never be run by the bot directly.
`reviewer-run` runs exactly one path, `/usr/local/libexec/sovafit-claude/claude`, and exits 70 unless that file and every parent are root-owned and not group/other-writable. No link, and `/usr/local/bin` stays as it is.
`/usr/local/libexec` does not exist yet; this creates it `root:wheel 755`.
```
bash -euo pipefail <<'EOF'
SRC=/opt/homebrew/Caskroom/claude-code/2.1.332/claude
DST=/usr/local/libexec/sovafit-claude/claude
[ -f "$SRC" ] && [ ! -L "$SRC" ] || { echo "STOP: $SRC is not a regular file (version moved?): find it with readlink -f /opt/homebrew/bin/claude"; exit 1; }
file "$SRC" | grep -q 'Mach-O 64-bit executable arm64' || { echo "STOP: not a single native arm64 binary"; exit 1; }
sudo install -d -o root -g wheel -m 755 /usr/local/libexec /usr/local/libexec/sovafit-claude
sudo install -o root -g wheel -m 755 "$SRC" "$DST"
[ "$(/usr/bin/shasum -a 256 < "$SRC")" = "$(/usr/bin/shasum -a 256 < "$DST")" ] || { echo "STOP: copy differs from source"; exit 1; }
codesign --verify --strict "$DST" || { echo "STOP: code signature broken by the copy"; exit 1; }
chk() { got=$(stat -f '%Sp %Su:%Sg' "$1") || got=MISSING; [ "$got" = "$2" ] || { echo "STOP: $1 is '$got', want '$2'"; exit 1; }; }
chk /usr/local "drwxr-xr-x root:wheel"
chk /usr/local/libexec "drwxr-xr-x root:wheel"
chk /usr/local/libexec/sovafit-claude "drwxr-xr-x root:wheel"
chk "$DST" "-rwxr-xr-x root:wheel"
ver=$("$DST" --version </dev/null) || ver="(failed to run)"
[ "$ver" = "2.1.332 (Claude Code)" ] || { echo "STOP: unexpected version: $ver"; exit 1; }
echo "OK-claude-binary"
EOF
```
(After a Claude update on the Mac, the bot keeps running the old copy until this block is re-run with the new Caskroom path.)

### 6. Give `sovareview` a subscription token (needs steps 4 and 5)
An interactive `claude` login does not survive the bot's headless `sudo` + `env -i` call (it answers "Not logged in": the login lives in a keychain that only a GUI session unlocks). Use the official long-lived token instead (`claude setup-token`, subscription billing, inference only; the bot runs it as `CLAUDE_CODE_OAUTH_TOKEN` inside `env -i`, so no API key and no pay-per-token billing). The token lives only in `/Users/sovareview/.sovafit-review/oauth-token` (dir 700, file 600, owned by `sovareview`); `reviewer-run` refuses to start if it is missing, loose, a symlink or malformed. Never paste it in chat, a PR or a shell history.
1. In the `sovareview` desktop session, open Terminal and run `/usr/local/libexec/sovafit-claude/claude setup-token`; sign in with the owner's subscription and copy the token it prints.
2. Still as `sovareview`, save it without echoing it: `umask 077; mkdir -p ~/.sovafit-review; chmod 700 ~/.sovafit-review; read -rs T; printf '%s\n' "$T" > ~/.sovafit-review/oauth-token; unset T; chmod 600 ~/.sovafit-review/oauth-token` (paste at the silent prompt, Enter). Clear the clipboard.
3. Lifetime and revocation: Anthropic documents the token as valid for one year, with no refresh; calendar a rotation (repeat 1-2, overwrite the file) before it ends. Revocation is **not documented**: to cut it off now, delete the file (the bot then refuses to start) and remove the old keychain login there (`claude` then `/logout`); check the owner's Claude account settings for a way to end the token's access and treat it as unverified until you have seen it. Plans: Pro, Max, Ultra, Team and Enterprise are listed with no per-tier difference, so a downgrade from Ultra to Max needs no change (if the reviewer later answers 401/"invalid", re-run 1-2).
4. No paid fallback: the bot never has an API key (`env -i`; a test proves `ANTHROPIC_*` from the caller never reaches claude) and never uses `--bare`. A bad or expired token fails closed with an error; it does not switch to pay-per-token billing.
If `setup-token` is unavailable for the plan, **stop**: do not weaken any permission, do not log in as yourself or copy credentials, and report the exact message to the coordinator.
Then confirm the token works from the scrubbed environment the bot uses, and that its `~/.claude` has no hooks, settings, CLAUDE.md or MCP config (one small Haiku call):
```
bash -euo pipefail <<'EOF'
out=$(sudo -u sovareview sh -c 'cd /private/var/sovafit-review/neutral && exec </dev/null /usr/bin/env -i PATH=/usr/bin:/bin HOME=/Users/sovareview LANG=en_US.UTF-8 /bin/bash -c "CLAUDE_CODE_OAUTH_TOKEN=\$(<\$HOME/.sovafit-review/oauth-token); export CLAUDE_CODE_OAUTH_TOKEN; exec /usr/local/libexec/sovafit-claude/claude -p \"reply with the single word ok\" --model haiku --setting-sources \"\" --no-session-persistence --tools \"\""') || { echo "STOP: the reviewer login command failed (not logged in?)"; exit 1; }
case "$out" in *[Oo]k*) ;; *) echo "STOP: reviewer login did not answer: $out"; exit 1;; esac
extra=$(sudo ls -A /Users/sovareview/.claude 2>/dev/null | grep -E '^(settings(\.local)?\.json|CLAUDE\.md|hooks|\.mcp\.json|commands|agents)$' || true)
[ -z "$extra" ] || { echo "STOP: unexpected reviewer config: $extra"; exit 1; }
echo "OK-reviewer-login"
EOF
```

### 7. Install the wrapper (fail closed; nothing in the checkout runs as root)
**Never run repo scripts as root and never hash with the script being installed**: the checkout is writable by your own builder sessions. This block uses only `install`, `sed`, `diff` and `/usr/bin/shasum`.
It edits the three numbers into a private copy of `config.prod.sh` (exactly three lines may change), copies an explicit file list into the root-only staging directory, compares the staged
copies with the commit's own content from git, and only then installs. Fill in the three numbers from step 2:
```
bash -euo pipefail <<'EOF'
export GIT_NO_REPLACE_OBJECTS=1; git() { /usr/bin/git "$@"; }
EXPECT=PASTE_THE_SAME_40_HEX_FROM_STEP_1
APP_ID=PASTE_APP_ID_DIGITS; INSTALL_ID=PASTE_INSTALLATION_ID_DIGITS; BOT_ID=PASTE_BOT_USER_ID_DIGITS
for v in "$APP_ID" "$INSTALL_ID" "$BOT_ID"; do case "$v" in ''|*[!0-9]*) echo "STOP: not digits: $v"; exit 1;; esac; done
G=~/sovafit-install; SRC=$G/scripts/review-bot; H=$(git -C "$G" rev-parse HEAD) || { echo "STOP: cannot read the install checkout"; exit 1; }
[ "$H" = "$EXPECT" ] || { echo "STOP: HEAD is not the step-1 sha"; exit 1; }
[ "$(git -C ~/sovafit rev-parse origin/main)" = "$EXPECT" ] || { echo "STOP: origin/main moved since step 1"; exit 1; }
git -C "$G" diff --quiet "$H" -- scripts/review-bot || { echo "STOP: checkout changed since step 1"; exit 1; }
D=/usr/local/libexec/sovafit-review; S=/private/var/sovafit-review/stage; W=$(mktemp -d) || { echo "STOP: mktemp failed"; exit 1; }; trap 'rm -rf "$W"' EXIT
sed -e "s/^APP_ID=\"CHANGE_ME\".*/APP_ID=\"$APP_ID\"/" -e "s/^INSTALL_ID=\"CHANGE_ME\".*/INSTALL_ID=\"$INSTALL_ID\"/" -e "s/^BOT_ID=\"CHANGE_ME\".*/BOT_ID=\"$BOT_ID\"/" "$SRC/config.prod.sh" > "$W/config.prod.sh"
! grep -qE '^(APP_ID|INSTALL_ID|BOT_ID)="CHANGE_ME"' "$W/config.prod.sh" || { echo "STOP: a CHANGE_ME is left in config.prod.sh"; exit 1; }
cnt() { { diff "$1" "$2" || true; } | { grep -c "$3" || true; }; }   # diff exits 1 when files differ, grep -c exits 1 on 0 matches: both are expected here
[ "$(cnt "$SRC/config.prod.sh" "$W/config.prod.sh" '^>')" = 3 ] || { echo "STOP: config.prod.sh must differ in exactly 3 lines"; exit 1; }
[ -z "$(sudo ls -A "$S")" ] || { echo "STOP: staging dir not empty"; exit 1; }
sudo install -d -o root -g wheel -m 755 "$D"
for f in review-pr reviewer-run lib.sh reviewer-lib.sh autotrigger.sh autotrigger-lib.sh; do sudo install -o root -g wheel -m 644 "$SRC/$f" "$S/$f"; done
sudo install -o root -g wheel -m 644 "$W/config.prod.sh" "$S/config.prod.sh"
for f in review-pr reviewer-run lib.sh reviewer-lib.sh autotrigger.sh autotrigger-lib.sh; do
  want=$(git -C "$G" show "$H:scripts/review-bot/$f" | /usr/bin/shasum -a 256 | cut -d' ' -f1) || { echo "STOP: cannot read $f from the commit"; exit 1; }
  got=$(sudo /usr/bin/shasum -a 256 "$S/$f" | cut -d' ' -f1) || { echo "STOP: cannot hash staged $f"; exit 1; }
  [ "$want" = "$got" ] || { echo "STOP: staged $f differs from the commit"; exit 1; }
done
sudo cat "$S/config.prod.sh" | diff - "$W/config.prod.sh" || { echo "STOP: staged config.prod.sh differs from the edited copy"; exit 1; }
git -C "$G" show "$EXPECT:scripts/review-bot/config.prod.sh" > "$W/config.orig" || { echo "STOP: cannot read config.prod.sh from $EXPECT"; exit 1; }
sudo cat "$S/config.prod.sh" > "$W/config.staged" || { echo "STOP: cannot read the staged config.prod.sh"; exit 1; }
chg=$( { diff "$W/config.orig" "$W/config.staged" || true; } | { grep '^>' || true; } | sed 's/^> //')
[ "$(printf '%s\n' "$chg" | wc -l | tr -d ' ')" = 3 ] || { echo "STOP: staged config differs from main in other than 3 lines"; exit 1; }
[ -z "$(printf '%s\n' "$chg" | { grep -vE '^(APP_ID|INSTALL_ID|BOT_ID)="[0-9]+"$' || true; })" ] || { echo "STOP: staged config has a changed line that is not a numeric id"; exit 1; }
[ "$(cnt "$W/config.orig" "$W/config.staged" '^<')" = 3 ] || { echo "STOP: removed-line count is not 3"; exit 1; }
sudo install -o root -g wheel -m 755 "$S/review-pr" "$S/reviewer-run" "$S/autotrigger.sh" "$D/"
sudo install -o root -g wheel -m 644 "$S/config.prod.sh" "$S/lib.sh" "$S/reviewer-lib.sh" "$S/autotrigger-lib.sh" "$D/"
sudo sh -c "cd $D && /usr/bin/shasum -a 256 review-pr config.prod.sh lib.sh reviewer-lib.sh reviewer-run autotrigger.sh autotrigger-lib.sh > MANIFEST.sha256 && chown root:wheel MANIFEST.sha256 && chmod 644 MANIFEST.sha256"
[ "$(sudo ls -A "$D" | LC_ALL=C sort | paste -sd' ' -)" = "MANIFEST.sha256 autotrigger-lib.sh autotrigger.sh config.prod.sh lib.sh review-pr reviewer-lib.sh reviewer-run" ] || { echo "STOP: unexpected files in $D"; exit 1; }
(cd "$D" && /usr/bin/shasum -a 256 -c MANIFEST.sha256 >/dev/null) || { echo "STOP: manifest check failed"; exit 1; }
chk() { got=$(stat -f '%Sp %Su:%Sg' "$1") || got=MISSING; [ "$got" = "$2" ] || { echo "STOP: $1 is '$got', want '$2'"; exit 1; }; }
chk "$D" "drwxr-xr-x root:wheel"; chk "$D/review-pr" "-rwxr-xr-x root:wheel"; chk "$D/reviewer-run" "-rwxr-xr-x root:wheel"
chk "$D/autotrigger.sh" "-rwxr-xr-x root:wheel"; chk "$D/autotrigger-lib.sh" "-rw-r--r-- root:wheel"; chk "$D/lib.sh" "-rw-r--r-- root:wheel"; chk "$D/reviewer-lib.sh" "-rw-r--r-- root:wheel"; chk "$D/config.prod.sh" "-rw-r--r-- root:wheel"; chk "$D/MANIFEST.sha256" "-rw-r--r-- root:wheel"
sudo find "$S" -mindepth 1 -delete
cp "$D/MANIFEST.sha256" ~/sovafit-ops/review-bot-manifest.txt
echo "OK-wrapper-installed sha=$H"
EOF
```
Never install `review-pr-test`, `reviewer-run-test`, `autotrigger-test`, `make-manifest.sh` (test helper only) or `test/`.

### 8. Audit log and sudoers (validated before it goes live)
Append-only audit log:
```
bash -euo pipefail <<'EOF'
sudo install -o sovasign -g staff -m 600 /dev/null /Users/sovasign/.sovafit/log/audit.log
sudo chflags sappnd /Users/sovasign/.sovafit/log/audit.log
[ "$(sudo ls -lO /Users/sovasign/.sovafit/log/audit.log | { grep -c sappnd || true; })" = 1 ] || { echo "STOP: sappnd not set"; exit 1; }
echo "OK-audit-log"
EOF
```
The sudoers file is written to the root-only staging directory, **syntax-checked there with `visudo -cf` before it is moved into `/etc/sudoers.d`** (a broken file in `sudoers.d` can lock out `sudo`),
installed `440 root:wheel`, and the whole configuration is checked again; if that fails the file is removed again:
```
bash -euo pipefail <<'EOF'
S=/private/var/sovafit-review/stage; F=$S/sovafit-review.sudoers; T=/etc/sudoers.d/sovafit-review
trap 'sudo rm -f "$F"' EXIT   # never leave the staged sudoers file behind, pass or fail
sudo grep -q '^#includedir /private/etc/sudoers.d' /etc/sudoers || { echo "STOP: /etc/sudoers does not include sudoers.d"; exit 1; }
[ ! -e "$T" ] || { echo "STOP: $T already exists"; exit 1; }
printf '%s\n' \
  'Defaults!/usr/local/libexec/sovafit-review/review-pr env_reset, !env_keep, !setenv, always_set_home' \
  'Defaults!/usr/local/libexec/sovafit-review/reviewer-run env_reset, !env_keep, !setenv, always_set_home' \
  'manishajain ALL=(sovasign) NOPASSWD: /usr/local/libexec/sovafit-review/review-pr [1-9]*' \
  'sovasign ALL=(sovareview) NOPASSWD: /usr/local/libexec/sovafit-review/reviewer-run /var/sovafit-review/work/pr*' \
  | sudo tee "$F" >/dev/null
sudo chown root:wheel "$F"; sudo chmod 440 "$F"
sudo visudo -cf "$F" || { echo "STOP: sudoers syntax error, nothing installed"; exit 1; }
sudo install -o root -g wheel -m 440 "$F" "$T"
sudo visudo -c || { sudo rm -f "$T"; echo "STOP: sudoers invalid after install; the file was removed again"; exit 1; }
[ "$(sudo stat -f '%Sp %Su:%Sg' "$T")" = "-r--r----- root:wheel" ] || { sudo rm -f "$T"; echo "STOP: wrong mode/owner, file removed"; exit 1; }
sudo rm -f "$F"
echo "OK-sudoers"
EOF
```
The `Defaults!<command>` form scopes the settings to the two wrapper commands only; your other `sudo` use is unchanged (never put them under `Defaults:manishajain`).
`env_reset` with no `env_keep` means nothing from the caller (HOME, TMPDIR, PWD, LANG, PATH...) reaches the scripts; both scripts also hardcode HOME and unset every other variable.
The signer refuses to run (exit 70) if its home holds `.jq`, `.curlrc`, `_curlrc` or `.netrc`. sudoers wildcards are loose (`*` also matches spaces); the scripts re-validate their one argument themselves.

### 9. Prove the permission boundaries with a DUMMY key (before the real key exists)
A throwaway key proves every boundary and the sudo path; it is worthless to GitHub. Create it as `sovasign` (it never appears on screen):
```
sudo -u sovasign -H sh -c 'cd / && umask 077 && /usr/bin/openssl genrsa -out /Users/sovasign/.sovafit/app.pem 2048'
```
Then run all probes. Each prints PASS or FAIL with the actual output; any FAIL stops the checklist. Expected results are listed after the block. `exit=` lines show the script's own exit codes.
```
bash -uo pipefail <<'EOF'
sudo -v    # asks for your password once, for the probes that need sudo; the five probes that must NOT be passwordless run `sudo -k` first, so this cache cannot help them
F=0
probe() { want=$1; label=$2; shift 2; out=$("$@" 2>&1 </dev/null); case "$out" in *"$want"*) echo "PASS $label";; *) echo "FAIL $label: got '$out', want '$want'"; F=1;; esac; }
W=/usr/local/libexec/sovafit-review/review-pr
probe "Permission denied" "owner cannot read the signer key" cat /Users/sovasign/.sovafit/app.pem
probe "Permission denied" "owner cannot list sovareview" ls /Users/sovareview
probe "Permission denied" "owner cannot list the work area" ls /private/var/sovafit-review/work
probe "Permission denied" "owner cannot list the neutral dir" ls /private/var/sovafit-review/neutral
probe "Permission denied" "owner cannot write the wrapper dir" touch /usr/local/libexec/sovafit-review/x
probe "Permission denied" "owner cannot write the claude dir" touch /usr/local/libexec/sovafit-claude/x
probe "Permission denied" "reviewer cannot read the signer key" sudo -u sovareview sh -c 'cd / && cat /Users/sovasign/.sovafit/app.pem'
probe "Permission denied" "reviewer cannot list the owner home" sudo -u sovareview sh -c 'cd / && ls /Users/manishajain'
probe "Permission denied" "reviewer cannot write the wrapper dir" sudo -u sovareview sh -c 'cd / && touch /usr/local/libexec/sovafit-review/x'
probe "Permission denied" "reviewer cannot write the claude dir" sudo -u sovareview sh -c 'cd / && touch /usr/local/libexec/sovafit-claude/x'
probe "Permission denied" "reviewer cannot add to the work area" sudo -u sovareview sh -c 'cd / && touch /private/var/sovafit-review/work/x'
probe "Permission denied" "signer cannot read the reviewer home" sudo -u sovasign sh -c 'cd / && ls /Users/sovareview'
probe "Permission denied" "signer cannot list the owner home" sudo -u sovasign sh -c 'cd / && ls /Users/manishajain'
probe "a password is required" "owner has no passwordless sudo to the signer, other commands" sudo -k -n -u sovasign /bin/ls
probe "a password is required" "owner has no passwordless sudo to the reviewer" sudo -k -n -u sovareview /bin/ls
probe "exit=64" "wrapper refuses two arguments" sh -c "sudo -k -n -u sovasign $W 7 8 >/dev/null 2>&1; echo exit=\$?"
probe "exit=64" "wrapper refuses a non-number" sh -c "sudo -k -n -u sovasign $W 7x >/dev/null 2>&1; echo exit=\$?"
probe "exit=17" "dummy key: integrity and sudo path pass, GitHub rejects the key (not exit 70)" sh -c "sudo -k -n -u sovasign $W 999999 >/dev/null 2>&1; echo exit=\$?"
probe "root:wheel" "wrapper dir is root-owned" stat -f '%Su:%Sg' /usr/local/libexec/sovafit-review/review-pr
probe "root:wheel" "claude binary is root-owned" stat -f '%Su:%Sg' /usr/local/libexec/sovafit-claude/claude
[ "$F" = 0 ] && echo "OK-boundaries" || { echo "STOP: a boundary check failed; do NOT install the real key"; exit 1; }
EOF
```
Expected: the thirteen "Permission denied" probes print `PASS`; the two `sudo -n` probes print `sudo: a password is required` (you are an admin, so a password-less run of anything but the two wrapper commands is impossible, and a password needs a terminal a builder session does not have);
exit codes 64, 64 and 17 (the dummy run talks to api.github.com once and is rejected; **70 would mean an integrity or config problem: STOP**); the last two probes print `root:wheel`.
Now delete the dummy key (`rm -P` does not overwrite on APFS, so there is no "secure delete": the dummy key is worthless anyway):
```
sudo rm /Users/sovasign/.sovafit/app.pem
```

### 10. The real key (only after step 9 printed `OK-boundaries`)
In the GitHub App settings generate the private key; it downloads to `~/Downloads`. The key text never appears in a command, a chat or an editor. APFS cannot securely overwrite a file (`rm -P` is a no-op there), so the real protection is **FileVault on** (the block checks it) plus deleting the download: afterwards also empty the Trash and remove the file from Safari's downloads list. If you ever doubt the key was exposed, delete it in the GitHub App settings and generate a new one (Key rotation). Replace the file name and run:
```
bash -euo pipefail <<'EOF'
K=~/Downloads/PASTE_THE_DOWNLOADED_KEY_FILE_NAME.pem
[ -f "$K" ] || { echo "STOP: key file not found"; exit 1; }
fdesetup status </dev/null | grep -q 'FileVault is On' || { echo "STOP: FileVault is not on; turn it on first"; exit 1; }
sudo install -o sovasign -m 600 "$K" /Users/sovasign/.sovafit/app.pem || { echo "STOP: could not install the key"; exit 1; }
rm "$K" || { echo "STOP: installed, but could not delete $K: delete it yourself and empty the Trash"; exit 1; }
[ "$(sudo stat -f '%Su %Lp' /Users/sovasign/.sovafit/app.pem)" = "sovasign 600" ] || { echo "STOP: key owner/mode wrong"; exit 1; }
echo "OK-real-key"
EOF
```
The wrapper refuses to run unless the key is a regular file (not a symlink) owned by `sovasign` with mode 600. The key never goes in the repo, a chat, or `sovareview`'s home.

### 11. Smoke test on a DEDICATED throwaway PR (never a real PR)
The throwaway PR is only for this test and is **closed, never merged**. Its branch is `chore/bot-smoke-throwaway-1`; its only content is one harmless line in `docs/bot-smoke-throwaway.md`.
Create it (from the clean install checkout; `chore/` follows the branch naming rule):
```
bash -euo pipefail <<'EOF'
cd ~/sovafit-install
git switch -c chore/bot-smoke-throwaway-1
printf 'Review-bot smoke test. Throwaway: close without merging.\n' > docs/bot-smoke-throwaway.md
git add docs/bot-smoke-throwaway.md
git commit -q -m "chore: review-bot smoke test (throwaway, do not merge)"
git push -q origin chore/bot-smoke-throwaway-1
gh pr create -R manishajain0824-sys/sovafit --base main --head chore/bot-smoke-throwaway-1 --title "THROWAWAY: review-bot smoke test (do not merge)" --body "Throwaway PR for the review-bot smoke test. Close without merging." </dev/null
gh pr view -R manishajain0824-sys/sovafit chore/bot-smoke-throwaway-1 --json number --jq '"OK-throwaway-pr number=" + (.number|tostring)'
EOF
```
Run the bot on it (replace `N` with the printed number). It must exit 0 and post one record:
```
sudo -n -u sovasign /usr/local/libexec/sovafit-review/review-pr N; echo "exit=$?"
```
Check what was posted: the first line of the bot's comment must be a Review-Record for exactly the PR's head sha (verdict `approve` or `fix-first` are both fine for this test):
```
bash -euo pipefail <<'EOF'
N=PASTE_N_HERE
case "$N" in ''|*[!0-9]*) echo "STOP: N must be digits"; exit 1;; esac
head=$(gh pr view -R manishajain0824-sys/sovafit "$N" --json headRefOid --jq .headRefOid) || { echo "STOP: cannot read the PR head"; exit 1; }
line=$(gh pr view -R manishajain0824-sys/sovafit "$N" --json comments --jq '[.comments[] | select(.author.login | test("^(app/)?sovafit-reviewer(\\[bot\\])?$")) | .body | split("\n")[0] | select(startswith("Review-Record: "))] | first') || { echo "STOP: cannot read the PR comments"; exit 1; }
echo "$line"
case "$line" in "Review-Record: sha=$head reviewer=claude-"*" scope="*" verdict="*) echo "OK-record-posted";; *) echo "STOP: no valid record for $head"; exit 1;; esac
EOF
```
Run it again: it must refuse a replay with `exit=10` and post nothing new:
```
sudo -n -u sovasign /usr/local/libexec/sovafit-review/review-pr N; echo "exit=$?"
```
Then close the throwaway PR and remove the branches and the install checkout:
```
bash -euo pipefail <<'EOF'
N=PASTE_N_HERE
gh pr close -R manishajain0824-sys/sovafit "$N" --comment "Smoke test done; closing without merging."
git -C ~/sovafit worktree remove --force ~/sovafit-install
git -C ~/sovafit push -q origin --delete chore/bot-smoke-throwaway-1
git -C ~/sovafit branch -D chore/bot-smoke-throwaway-1 2>/dev/null || true
echo "OK-throwaway-closed"
EOF
```

### 12. Stage 1 (after the smoke test passed)
The gate PR "bot OR writers" (security review, merged normally; done in PR "Stage 1 gate": `review-record.yml` also counts a record whose comment author has user id 367076882 AND type Bot, mapped to `@bot`; bot-only is the Stage 2 flip); then the bot runs live on 3-5 PRs next to the owner's records and the verdicts are compared. The owner's records still count: no lockout.
### 13. Stage 2 (bot-only gate)
Only after 5 clean PRs **and the owner's written go**; a second small PR flips the one-line mode.
### 14. Emergency recovery (owner only, no Claude needed; details in "Recovery" below)
(a) merge with the owner's admin bypass in the GitHub web UI; (b) if that is not enough, in the web UI temporarily untick the required check `review-record` in ruleset "Protect main" (28319153), merge the revert PR, re-tick;
(c) kill switch: see "Recovery" below (suspend or delete the App key first, stop the autotrigger daemon, then remove the sudoers file; the full removal list is there).
### 15. Phase 2C decision (owner, later, not part of this install)
Admin-credential separation. Without it the bot can stop a careless merge but not a builder session that uses the owner's admin bypass. Needed before any UNATTENDED merge; see the Phase 2B plan section 9.
### 16. Unverified until this install
Real `sudo` argument matching and the sudoers `Defaults` lines (step 9 probes them); the `sovafit-review` group modes (work dir 750 `sovasign:sovafit-review`, per-PR workdirs 550/440 made by the signer) and that `sovareview` can neither list nor read your home (700 since step 3); the root-owned
chain of the claude directory; `chflags sappnd`; `sovareview`'s real login surviving the scrubbed environment (step 6); the 14-minute kill across the sudo boundary; and the real Claude refusing outside reads from the neutral
cwd (run `REVIEW_BOT_REAL_CLAUDE=1 pnpm test:review-bot` on the Mac).

## What it is
`scripts/review-bot/` (bash + jq + openssl + curl, $0). Two privilege domains on one Mac:

| Domain | macOS user | Holds | Can do |
|---|---|---|---|
| signer | `sovasign` | App private key, state, audit log | mint 1 h tokens, read PRs, fetch the head, post the Review-Record. Never runs reviewer text or PR code |
| reviewer-runner | `sovareview` | Claude setup-token file only; **no GitHub key or token** | read a read-only copy of the PR and answer one JSON line |

Flow for `review-pr <n>` (run as `sovasign`): validate digits, scrub env, integrity self-check, take global slot + per-PR
lock, mint token, read PR (open, base `main`, head in this repo), per-sha checks (replay, max 3), fetch the exact head
tarball itself, strip `.claude/`, `CLAUDE.md`, `.git*`, hooks, symlinks, hand `sovareview` a read-only workdir
(`src/`, `pr.diff`, `pr-meta.json`, rubric from **main**), run Claude there with cwd in an empty neutral dir outside `/Users` (`/private/var/sovafit-review/neutral`) and only
Read/Grep/Glob limited by path rules to that one workdir (`Read(//<workdir>/**)`; the owner's home, `/etc` etc. are also
denied), run in their own process group with a 14-minute limit enforced by the runner itself and the signer's 15-minute limit, parse exactly `{"verdict":"approve|fix-first","scope":"full|scoped|security"}`, re-read the PR head
(stale: refuse), then the signer builds `Review-Record: sha=<40hex> reviewer=<id> scope=<s> verdict=<v>` itself and posts.
Reviewer text is never pasted anywhere. Diffs touching `supabase/`, `.github/`, `.claude/`, `CLAUDE.md`, `SECURITY.md`,
`scripts/`, and anything matching the merge gate's risky list (`supabase/migrations/`, `.github/`, `supabase/functions/`,
`apps/web/src/app/security`, any `middleware.ts`, package lockfiles, any path containing `auth` or `billing`, `review-record`) can only be approved with `scope=security`.
The gate's regex is copied into `lib.sh` as `RISKY_GATE_RE`; a test fails if it drifts from `scripts/review-record-eval.sh`.
A run whose result reports any permission denial, or no tool use at all (nothing was read), is refused (exit 14): the bot never approves unread code.

Exit codes: 0 posted, 10 replay, 11 verdict flip, 12 stale head, 13 max 3 reviews, 14 bad reviewer output, 15 base/PR
not eligible, 16 scope too low, 17 API or state error, 64 usage, 70 integrity/not configured, 75 busy.

## Autotrigger (no more `review-pr <n>` by hand; optional, owner only, after the smoke test passed)
**What it does.** Every ~2 min a LaunchDaemon runs `autotrigger.sh` as `sovasign`. It lists open PRs into `main` (read only, token minted exactly like `lib.sh`; no new
credentials, no new App permissions), and for the lowest-numbered PR that is not a draft, has a head in this repo, has **no bot Review-Record for its head sha** and whose
NEWEST `check` run on that exact sha (from the GitHub Actions app only; a failed rerun after an earlier success is not green) is **success**, it runs the unchanged `/usr/local/libexec/sovafit-review/review-pr <n>` (same integrity check, same global slot and locks, same
3-reviews-per-sha cap, plus a daily cap of 20 poller-started reviews across all PRs (UTC day; root can lower or raise it, max 1000, with `echo 10 | sudo tee /private/var/sovafit-review/MAX_PER_DAY`; a file that is not root-owned or is group/other-writable makes the cap 0, i.e. no reviews). One PR per poll, a random 0-45 s jitter before it runs, at most 3 tries per sha (counted before the run). Exit 75 (busy) and 17 (API/state) back off
5, 10, 20 ... up to 30 min; 10/11/12/13/15/16 (and 64/70/unknown) are final for that sha and never retried; 14 counts as a try. A red, pending or missing `check` is never reviewed.
It never merges, approves for anyone else, edits settings, pushes or updates branches, re-runs or skips CI, or touches the wrapper or the App key. It only reads the PR list,
comments and check runs, then calls the wrapper. Audit lines (`event=autotrigger-*`) go to the same audit log (repeating states such as idle/paused/check-unreadable are logged on change or at most hourly). **Pausing only stops new reviews; it never approves anything.**
Reading check runs needs the App permission `Checks: read`, which `lib.sh` requests (the owner must accept it on the installation, see "Permission change"). While it is not accepted the token request answers 422, and the poller and `review-pr` stop with `event=refused code=17 no token returned` every ~2 min until it is accepted (bounded: nothing is posted and no attempts are used). `reason=check-unreadable` now only means a 403/5xx on the check-runs read. Safe order: accept the permission on the installation FIRST, then reinstall (steps 1 and 7).

**Why the owner's normal user (and so every builder session) cannot change it:** the script and its library are root-owned in the manifest-checked wrapper directory (same
integrity self-check, exit 70 on any change); the plist is a root-owned LaunchDaemon; the kill-switch directory is owned by `sovasign` (only `sudo` creates or deletes `PAUSE`).
The script also refuses to run (exit 70) if its own path, the install dir, the plist or the kill-switch dir are writable by anyone but root (or `sovasign` for the kill-switch dir), or are symlinks.

**Install** (after steps 1 to 11; step 7 installs `autotrigger.sh` and `autotrigger-lib.sh` into the manifest, so re-run step 7 from the new `main` first):
```
bash -euo pipefail <<'EOF'
PATH=/usr/bin:/bin:/usr/sbin:/sbin   # every tool below is the system one; /usr/bin/sudo is called by its absolute path too
EXPECT=PASTE_THE_SAME_40_HEX_FROM_STEP_1
G=~/sovafit-install; D=/usr/local/libexec/sovafit-review; L=app.caltracker.review-autotrigger; P=/Library/LaunchDaemons/$L.plist
[ -f "$D/autotrigger.sh" ] || { echo "STOP: run step 7 first"; exit 1; }
(cd "$D" && /usr/bin/shasum -a 256 -c MANIFEST.sha256 >/dev/null) || { echo "STOP: manifest check failed"; exit 1; }
/usr/bin/sudo /usr/bin/install -d -o sovasign -g wheel -m 755 /private/var/sovafit-review/ctl
# the template is read ONLY from the verified commit (git show), never from the checkout's working files, which builder sessions can edit
H=$(/usr/bin/git -C "$G" rev-parse HEAD) || { echo "STOP: cannot read the install checkout"; exit 1; }
[ "$H" = "$EXPECT" ] || { echo "STOP: install checkout HEAD is not the step-1 sha (the one read from GitHub)"; exit 1; }
[ "$(/usr/bin/git -C ~/sovafit rev-parse origin/main)" = "$EXPECT" ] || { echo "STOP: origin/main moved since step 1"; exit 1; }
rm_plist() { /usr/bin/sudo /bin/launchctl bootout "system/$L" 2>/dev/null || true; /usr/bin/sudo /bin/rm -f "$P"; }
trap 'rm_plist' ERR   # any unguarded failure below (git show|sed|tee, chown, chmod) also removes the plist
/usr/bin/git -C "$G" show "$H:scripts/review-bot/launchd/$L.plist.template" \
  | /usr/bin/sed -e 's#__SIGNER_USER__#sovasign#' -e "s#__INSTALL_DIR__#$D#" | /usr/bin/sudo /usr/bin/tee "$P" >/dev/null
/usr/bin/sudo /usr/sbin/chown root:wheel "$P"; /usr/bin/sudo /bin/chmod 644 "$P"
if /usr/bin/sudo /usr/bin/grep -q '__' "$P"; then rm_plist; echo "STOP: placeholder left in plist"; exit 1; fi
/usr/bin/sudo /usr/bin/plutil -lint "$P" || { rm_plist; echo "STOP: plist invalid, removed"; exit 1; }
# the installed plist must be EXACTLY the expected content: UserName sovasign, one program argument, and no other keys
want=$(/usr/bin/jq -nSc --arg l "$L" --arg p "$D/autotrigger.sh" '{Label:$l,UserName:"sovasign",ProgramArguments:[$p],StartInterval:120,RunAtLoad:false,ProcessType:"Background",StandardOutPath:"/dev/null",StandardErrorPath:"/dev/null"}') || { rm_plist; echo "STOP: cannot build the expected plist"; exit 1; }
got=$(/usr/bin/sudo /usr/bin/plutil -convert json -o - "$P" | /usr/bin/jq -Sc .) || got=UNREADABLE
[ "$got" = "$want" ] || { rm_plist; echo "STOP: plist content differs from the expected one, removed"; exit 1; }
[ "$(/usr/bin/sudo /usr/bin/plutil -extract UserName raw -o - "$P")" = sovasign ] || { rm_plist; echo "STOP: UserName is not sovasign, removed"; exit 1; }
chk() { got=$(/usr/bin/sudo /usr/bin/stat -f '%Sp %Su:%Sg' "$1") || got=MISSING; [ "$got" = "$2" ] || { rm_plist; echo "STOP: $1 is '$got', want '$2'"; exit 1; }; }
chk "$P" "-rw-r--r-- root:wheel"; chk /private/var/sovafit-review/ctl "drwxr-xr-x sovasign:wheel"; chk "$D/autotrigger.sh" "-rwxr-xr-x root:wheel"
trap - ERR
echo "OK-autotrigger-files (not started yet; run the probes, then the start command)"
EOF
```
**Probes (run as your normal user, NOT sudo; every line must start with `OK`, any `FAIL` means stop and fix owner/mode before starting):**
```
D=/usr/local/libexec/sovafit-review; P=/Library/LaunchDaemons/app.caltracker.review-autotrigger.plist; C=/private/var/sovafit-review/ctl
no() { if "$@" 2>/dev/null; then echo "FAIL: succeeded: $*"; else echo "OK  denied: $*"; fi; }
no sh -c ": >> $D/autotrigger.sh"; no sh -c ": >> $D/autotrigger-lib.sh"; no sh -c ": >> $D/MANIFEST.sha256"; no touch "$D/new"
no sh -c ": >> $P"; no rm -f "$P"; no touch "$C/PAUSE"; no rm -f "$C/PAUSE"; no touch "$C/x"; no mv "$D/autotrigger.sh" "$D/x"
```

**Start:** `sudo launchctl bootstrap system /Library/LaunchDaemons/app.caltracker.review-autotrigger.plist` (the first poll is also the first live review; pause first if you want to watch).
**Status:** `sudo launchctl print system/app.caltracker.review-autotrigger | head -20` and `sudo grep autotrigger /Users/sovasign/.sovafit/log/audit.log | tail -20`
**Kill switch (pause; stops new reviews only, never approves):** `sudo -u sovasign touch /private/var/sovafit-review/ctl/PAUSE`
**Resume:** `sudo -u sovasign rm /private/var/sovafit-review/ctl/PAUSE`
**Stop and uninstall:** `sudo launchctl bootout system/app.caltracker.review-autotrigger; sudo rm /Library/LaunchDaemons/app.caltracker.review-autotrigger.plist` (to also remove the scripts, reinstall step 7 from a `main` without them).
**Update:** change the scripts in a PR (security scope), then repeat step 7 from the new `main`; the plist normally never changes.
**Tests:** `pnpm test:review-bot` covers the poller (fake wrapper, mock GitHub): check gating, draft/fork/record skips, one PR per poll, 3 tries per sha, every exit-code rule, the kill switch (no network at all), no write verbs, env overrides ignored and every permission refusal above.

## Tests (no credentials, no network)
`pnpm test:review-bot` (also part of `pnpm check`). Off macOS it prints a NOT RUN banner and exits 0 (set `REVIEW_BOT_REQUIRE=1` to make that a failure). The checks that call the real `claude` (a few Haiku calls) only run with `REVIEW_BOT_REAL_CLAUDE=1`. Uses a local mock GitHub API, a throwaway RSA key and a
mock `claude`. Covers forged/injected reviewer output, look-alike authors, stale sha, replay, flip, max reviews, 10x
concurrent same PR (exactly 1 post), concurrent different PRs, global cap, bad args, env/PATH/BASH_ENV overrides, state-dir
symlink/TOCTOU, malicious `.claude`/hooks/CLAUDE.md/scripts (canary proves nothing executes), wrapper tamper detection,
token/key/JWT leak scan of logs, state and sampled `ps`.

## Updating the wrapper
Change in a PR, review (security scope), merge, repeat checklist steps 1 and 7 from the new `main` (they re-verify against GitHub and main). Any edit on the Mac
without `sudo` fails the integrity check (exit 70) by design.
Permission change (Pull requests read -> write, Issues write -> read, add Checks read-only; owner only): GitHub App settings -> Permissions -> Repository permissions -> set them (Checks: Read-only), save; then Install App -> accept the new permissions on the installation (until accepted, the bot's token request answers 422). Then reinstall (steps 1 and 7; `lib.sh` is hashed). Posting a PR comment with Issues write + Pull requests read is a 403 (github/rest-api-description#6994); Contents stays read.

## Recovery
- Re-running step 7 says "staging dir not empty": empty it, then re-run the whole block from its top:
  `sudo find /private/var/sovafit-review/stage -mindepth 1 -delete`
- Integrity check fails (exit 70): do not "fix" in place. Re-run checklist steps 1 and 7 (they fail closed) from a clean checkout of `main`.
- Stuck lock or slot: `sudo -u sovasign ls /Users/sovasign/.sovafit/state/locks /Users/sovasign/.sovafit/state/slots`; dead-pid locks are taken over automatically. If a live pid
  looks wrong, check `ps`, then `sudo -u sovasign rm -rf` that one directory.
- A sha is stuck (3 reviews used or a record posted): intended. Push a new commit (new sha). The owner can merge with the
  admin bypass as in `docs/runbooks/review-records.md` / the Phase 2B plan section 4.
- Wrong record posted: delete the comment in the GitHub web UI; the state for that sha still says "posted", so push a new
  commit to get a fresh review.
- Kill switch (owner only, no Claude needed), in this order:
  1. GitHub -> the App -> Suspend, and delete its private key (stops all posting at once).
  2. Stop the autotrigger daemon first (removing sudoers alone does NOT stop it, it runs as `sovasign` from launchd): `sudo launchctl bootout system/app.caltracker.review-autotrigger; sudo rm -f /Library/LaunchDaemons/app.caltracker.review-autotrigger.plist; sudo -u sovasign touch /private/var/sovafit-review/ctl/PAUSE`. Then `sudo rm -f /etc/sudoers.d/sovafit-review` (the wrappers can no longer be run as another user).
  3. `sudo chflags nosappnd /Users/sovasign/.sovafit/log/audit.log` (the append-only flag blocks deleting the home).
  4. `sudo sysadminctl -deleteUser sovasign` and `sudo sysadminctl -deleteUser sovareview`.
  5. `sudo rm -rf /usr/local/libexec/sovafit-review /usr/local/libexec/sovafit-claude /private/var/sovafit-review`, then `sudo dseditgroup -o delete sovafit-review`.
  6. Restore your home folder mode (step 3 changed it to 700; the old mode was saved): `sudo chmod "$(cat ~/sovafit-ops/review-bot-home-mode-before.txt)" /Users/manishajain`. Never touch `/Users/parvjain`.
- Re-running step 8: the audit log is append-only, so first `sudo chflags nosappnd /Users/sovasign/.sovafit/log/audit.log` and `sudo rm /Users/sovasign/.sovafit/log/audit.log`; if `/etc/sudoers.d/sovafit-review` already exists the sudoers block stops by design: `sudo rm /etc/sudoers.d/sovafit-review`, then re-run the block.

## Key rotation (template)
1. GitHub App settings -> Generate a new private key (the old one stays valid).
2. Install the new key exactly as in checklist step 10 (no key text in a command line or chat):
   the step 10 block with the new file name (it checks FileVault, installs, then deletes the download).
3. Run one review on a throwaway PR to confirm the new key mints tokens.
4. GitHub App settings -> delete the old key. If the old key may have leaked: do step 4 first, accept a short outage, then 1-3.
5. No wrapper reinstall is needed (the key path is fixed; the key is not in the manifest).

## Not verified in Stage 0 (needs the owner's Mac and a real login)
- The reviewer's real auth: an interactive login answers "Not logged in" under `env -i` + headless `sudo`. Step 6 now uses `claude setup-token`
  + `CLAUDE_CODE_OAUTH_TOKEN` (verified 2.1.332: under `env -i` with a dummy token claude reports a 401, i.e. the variable is honored). A real
  token, and subscription billing, are confirmed only by the step 6 check on the owner's Mac.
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
