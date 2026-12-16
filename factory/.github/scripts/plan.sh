#!/usr/bin/env bash
set -euo pipefail

# Only a PR merge commit with a known base may take the short path. Include
# deleted paths and both sides of renames. Unknown diffs run the full suite.
full=true
if [[ "$GITHUB_EVENT_NAME" == pull_request ]]; then
  if git diff --quiet --no-renames "$BASE_SHA" HEAD -- . \
      ':(exclude)README.md' ':(glob,exclude)docs/**/*.md' ':(exclude)site/**'; then
    full=false
  fi
elif [[ "$GITHUB_EVENT_NAME" == push && "$GITHUB_REF_TYPE" == tag ]]; then
  version=$(node -p "require('./package.json').version")
  number='(0|[1-9][0-9]*)'
  if [[ ! "$GITHUB_REF_NAME" =~ ^v${number}\.${number}\.${number}$ || "$GITHUB_REF_NAME" != "v$version" ]]; then
    echo "::error::Release tag must be vMAJOR.MINOR.PATCH and match package.json"
    exit 1
  fi
  if ! git merge-base --is-ancestor HEAD origin/main; then
    echo "::error::Release commit must already be on main"
    exit 1
  fi
fi
echo "full=$full" >> "$GITHUB_OUTPUT"
