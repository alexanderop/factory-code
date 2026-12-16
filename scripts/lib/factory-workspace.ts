import * as Hash from "effect/Hash";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { ChildProcess } from "effect/process";

class FactoryStartupError extends Schema.TaggedError<FactoryStartupError>()("FactoryStartupError", {
  message: Schema.String,
}) {}

// The dev runner owns both processes. Only advertise the actual bound loopback socket.
export const startFactoryWorkspace = Effect.fn("FactoryWorkspace.start")(function* (
  env: NodeJS.ProcessEnv,
  home: string,
) {
  const path = yield* Path.Path;
  const cwd = path.resolve(import.meta.dirname, "../../factory-workspace");
  const node = yield* HostProcess.ExecutablePath;
  const build = yield* ChildProcess.make(node, ["node_modules/vite/bin/vite.js", "build"], {
    cwd,
    stdout: "inherit",
    stderr: "inherit",
    stdin: "ignore",
  });
  if ((yield* build.exitCode) !== 0) {
    return yield* new FactoryStartupError({
      message: "Factory build failed. Run pnpm run factory:install before starting.",
    });
  }
  const parent = `http://127.0.0.1:${env.PORT}`;
  const child = yield* ChildProcess.make(node, ["server/main.ts"], {
    cwd,
    stdin: "ignore",
    stdout: "pipe",
    detached: false,
    extendEnv: true,
    forceKillAfter: "4 seconds",
    stderr: "inherit",
    env: {
      // A stable origin keeps browser drafts available across restarts of this home.
      FACTORY_CODE_PORT: String(24000 + (Math.abs(Hash.string(home)) % 12000)),
      FACTORY_CODE_HOME: path.join(home, "factories"),
      FACTORY_CODE_PARENT: parent,
    },
  });
  const ready = yield* child.stdout.pipe(
    Stream.decodeText(),
    Stream.splitLines,
    Stream.filter((line) => /^Factory Code ready at http:\/\/127\.0\.0\.1:\d+$/.test(line)),
    Stream.runHead,
    Effect.timeout("45 seconds"),
  );
  if (Option.isNone(ready)) {
    return yield* new FactoryStartupError({ message: "Factory workspace exited before startup." });
  }
  env.VITE_FACTORY_ORIGIN = ready.value.slice("Factory Code ready at ".length);
  env.VITE_FACTORY_PARENT = parent;
  return child.exitCode.pipe(
    Effect.flatMap((code) =>
      Effect.fail(
        new FactoryStartupError({
          message: `Factory workspace exited (${code}). Restart Factory Code.`,
        }),
      ),
    ),
  );
});
