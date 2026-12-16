import { claudeInvocation } from "./claudeSkills.ts";
import type { Ask } from "../../ports.ts";
import { claudeQuestions } from "./questions.ts";
import { Schema as S } from "effect";
import type { Writable } from "node:stream";
import type { claudeFiles } from "./steerFiles.ts";
import type { Steer, SteerFile } from "../../ports.ts";

const notice = S.is(
  S.Struct({
    type: S.String,
    uuid: S.optionalKey(S.String),
    isReplay: S.optionalKey(S.Boolean),
    parent_tool_use_id: S.optionalKey(S.NullOr(S.String)),
    is_error: S.optionalKey(S.Boolean),
  }),
);

// A second message can be replayed after the first result. Closing stdin
// at the first response would race that handoff. Keep the process until
// Claude has acknowledged the exact message and reported its result.
export function claudeInput(
  stdin: Writable,
  input: string,
  ready: (send: Steer) => void,
  folder: ReturnType<typeof claudeFiles>,
  ask: Ask | undefined,
  permission: import("../../ports.ts").RequestPermission | undefined,
  skill: string | undefined,
  cwd: string,
) {
  let pending:
    | { uuid: string; accept: () => void; fail: (reason: Error) => void }
    | undefined;

  let closed = false,
    preparing = false;

  function write(uuid: string, text: string, command?: string) {
    const content = command
      ? [
          { type: "text", text },
          { type: "text", text: command },
        ]
      : text;

    stdin.write(
      JSON.stringify({
        type: "user",
        message: { role: "user", content },
        uuid,
        session_id: "",
        parent_tool_use_id: null,
      }) + "\n",
    );
  }

  function finish() {
    if (closed) return;
    closed = true;
    pending?.fail(
      Error(
        "Claude ended before confirming delivery. Check the conversation before retrying.",
      ),
    );
    pending = undefined;
    stdin.end();
  }

  function send(text: string, files: readonly SteerFile[]) {
    return new Promise<void>((accept, fail) => {
      if (closed || pending || stdin.destroyed)
        return fail(Error("Claude is no longer ready for another message."));
      pending = { uuid: crypto.randomUUID(), accept, fail };
      const uuid = pending.uuid;

      if (!files.length && !text.includes("$")) return write(uuid, text);
      preparing = true;
      void Promise.all([
        files.length ? folder.prepare(text, files) : text,
        claudeInvocation(cwd, text),
      ])
        .then(([message, command]) => {
          preparing = false;

          if (!closed && pending?.uuid === uuid) write(uuid, message, command);
        })
        .catch(() => {
          preparing = false;

          if (pending?.uuid === uuid) pending = undefined;
          fail(
            Error(
              "Unable to prepare files or skills for Claude. Check the message before retrying.",
            ),
          );
        });
    });
  }

  const questions = claudeQuestions(
    ask,
    folder,
    (line) => {
      if (closed || stdin.destroyed) throw Error("Claude stopped.");
      stdin.write(line);
    },
    permission,
  );

  const first = crypto.randomUUID();
  write(first, input, skill);

  return {
    finish,
    observe(event: S.Json) {
      if (closed || !notice(event)) return false;
      questions(event);

      if (event.parent_tool_use_id) return false;

      if (event.type === "result" && (preparing || !pending || event.is_error))
        finish();

      if (event.type !== "user" || !event.isReplay) return false;

      if (event.uuid === first) ready(send);

      if (!pending || event.uuid !== pending.uuid) return false;
      pending.accept();
      pending = undefined;

      return true;
    },
  };
}
