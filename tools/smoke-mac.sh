#!/bin/bash
set -euo pipefail

image="release/Factory-Code-$(node -p "require('./package.json').version")-$(node -p process.arch).dmg"
mount_dir=$(mktemp -d)
hdiutil attach -nobrowse -readonly -mountpoint "$mount_dir" "$image"
trap 'hdiutil detach "$mount_dir"' EXIT
FACTORY_CODE_TEST_DESKTOP="$mount_dir/Factory Code.app/Contents/MacOS/Electron" node tests/desktop.ts
