#!/usr/bin/env bash
set -euo pipefail

# Verify each Linux runner tool before extracting or executing it.
install_tool() {
  local name=$1 url=$2 digest=$3 archive="$RUNNER_TEMP/$1.tar.gz"
  curl --fail --silent --show-error --location --retry 3 "$url" -o "$archive"
  echo "$digest  $archive" | sha256sum --check
  tar -xzf "$archive" -C "$RUNNER_TEMP" "$name"
}

install_tool actionlint \
  https://github.com/rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_linux_amd64.tar.gz \
  8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8
install_tool zizmor \
  https://github.com/zizmorcore/zizmor/releases/download/v1.33.1/zizmor-x86_64-unknown-linux-gnu.tar.gz \
  3e6a301c7a820a2501915f5a9de8c0486da82bdec7965f068477538a98743d43

"$RUNNER_TEMP/actionlint"
"$RUNNER_TEMP/zizmor" --offline --min-severity medium .github
shellcheck .github/scripts/*.sh tools/smoke-mac.sh
