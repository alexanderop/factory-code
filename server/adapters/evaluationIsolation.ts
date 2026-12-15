import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";

// The model and the verifier run separately. Pass paths as parameters so even
// unusual checkout names cannot change the sandbox profile.
const profile = `(version 1)
(allow default)
(deny network*)
(deny process-fork)
(deny file-write* (subpath "/"))
(deny file-read* (subpath "/Users") (subpath "/Volumes")
  (subpath "/private/tmp") (subpath "/private/var/folders")
  (subpath (param "PROJECT")) (subpath (param "USERHOME")))
(allow file-read* (literal (param "EXE")) (literal (param "MODEL")) (subpath (param "RUN")))
(allow file-write* (subpath (param "RUN")) (literal "/dev/null"))`;

const executable = "/usr/bin/sandbox-exec";

export function offlineAvailable() {
  return process.platform === "darwin" && existsSync(executable);
}

export function offlineCommand(
  project: string,
  dir: string,
  program: string,
  args: string[],
  model?: string,
) {
  if (!offlineAvailable())
    throw Error("Offline evaluation requires the macOS sandbox.");
  const exe = realpathSync(program);
  const cwd = realpathSync(dir);

  return {
    program: executable,
    args: [
      "-D",
      "USERHOME=" + realpathSync(homedir()),
      "-D",
      "PROJECT=" + realpathSync(project),
      "-D",
      "EXE=" + exe,
      "-D",
      "MODEL=" + (model ? realpathSync(model) : exe),
      "-D",
      "RUN=" + cwd,
      "-p",
      profile,
      exe,
      ...args,
    ],
    cwd,
    env: { HOME: cwd, TMPDIR: cwd, ELECTRON_RUN_AS_NODE: "1" },
  };
}
