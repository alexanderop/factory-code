// The macOS node-pty 1.1 prebuild ships its spawn helper without execute bits.
const { existsSync, chmodSync } = require("node:fs");
const { dirname, join } = require("node:path");

if (process.platform === "darwin") {
  const helper = join(
    dirname(require.resolve("node-pty")),
    "..",
    "prebuilds",
    "darwin-" + process.arch,
    "spawn-helper",
  );

  if (existsSync(helper)) chmodSync(helper, 0o755);
}
