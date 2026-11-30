#!/usr/bin/env bash
# Writes the App Store Connect API key for one step of .github/workflows/ios-testflight.yml (sourced, not run).
# Reads ASC_API_KEY_P8 (base64), ASC_API_KEY_ID, ASC_ISSUER_ID and ASC_API_KEY_PATH from the step's env; writes the key
# there with mode 600 and deletes it when the step's shell exits. Never prints a secret.
# Usage (in a workflow step): source scripts/ci-asc-key.sh
fail() { echo "::error::$1"; exit 1; }
[ -n "${ASC_API_KEY_P8:-}" ] || fail "Secret ASC_API_KEY_P8 is not set in the production Environment."
[ -n "${ASC_API_KEY_ID:-}" ] || fail "Secret ASC_API_KEY_ID is not set in the production Environment."
[ -n "${ASC_ISSUER_ID:-}" ] || fail "Secret ASC_ISSUER_ID is not set in the production Environment."
[ -n "${ASC_API_KEY_PATH:-}" ] || fail "ASC_API_KEY_PATH is not set."
printf '%s' "$ASC_API_KEY_ID" | grep -Eq '^[A-Z0-9]{10}$' || fail "ASC_API_KEY_ID does not look like a key ID."
trap 'rm -f "$ASC_API_KEY_PATH"' EXIT
(
  umask 077
  mkdir -p "$(dirname "$ASC_API_KEY_PATH")"
  printf '%s' "$ASC_API_KEY_P8" | base64 --decode > "$ASC_API_KEY_PATH" 2>/dev/null
) || fail "ASC_API_KEY_P8 is not valid base64."
chmod 600 "$ASC_API_KEY_PATH"
head -1 "$ASC_API_KEY_PATH" | grep -q 'BEGIN PRIVATE KEY' || fail "ASC_API_KEY_P8 does not decode to a .p8 private key."
unset ASC_API_KEY_P8
