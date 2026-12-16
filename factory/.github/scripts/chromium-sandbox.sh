#!/usr/bin/env bash
set -euo pipefail

# Ubuntu restricts unprivileged user namespaces. Allow just Playwright's
# headless shell on this ephemeral runner, leaving the host policy intact.
restriction=/proc/sys/kernel/apparmor_restrict_unprivileged_userns
if [[ -f "$restriction" && $(<"$restriction") == 1 ]]; then
  sudo apparmor_parser -r <<'PROFILE'
abi <abi/4.0>,
include <tunables/global>

profile factory-playwright /home/runner/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux*/chrome-headless-shell flags=(unconfined) {
  userns,
}
PROFILE
fi
