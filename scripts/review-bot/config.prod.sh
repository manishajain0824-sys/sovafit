# shellcheck shell=bash
# PRODUCTION constants (SIGNER domain). Installed root:wheel; part of the sha256 manifest. Owner fills the CHANGE_ME values
# at install time (see docs/runbooks/review-bot.md). Never read from env.
REPO="manishajain0824-sys/sovafit"
APP_ID="CHANGE_ME"          # GitHub App id (numeric)
INSTALL_ID="CHANGE_ME"      # App installation id (numeric)
BOT_ID="CHANGE_ME"          # numeric user id of the App's bot user (type Bot)
API_URL="https://api.github.com"
KEY_FILE="/Users/sovasign/.sovafit/app.pem"
STATE_DIR="/Users/sovasign/.sovafit/state"
LOG_FILE="/Users/sovasign/.sovafit/log/audit.log"     # root sets `chflags sappnd` on it (append-only)
WORK_ROOT="/var/sovafit-review/work"                  # sovasign:sovafit-review 750; only the signer and sovareview can enter
WORK_GROUP="sovafit-review"                           # group of exactly {sovasign, sovareview}; workdir files get 440/550
MAX_CONCURRENT=2
REVIEW_TIMEOUT=900
RUNNER_BIN="/usr/local/libexec/sovafit-review/reviewer-run"
for v in APP_ID INSTALL_ID BOT_ID; do
  case "${!v}" in ''|*[!0-9]*) echo "review-bot: $v not configured (still CHANGE_ME)" >&2; exit 70;; esac
done
run_runner() { /usr/bin/sudo -n -u sovareview "$RUNNER_BIN" "$1"; }
