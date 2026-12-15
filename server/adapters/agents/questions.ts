import { claudeApproval } from "./permissions.ts";
import { Schema as S } from "effect";
import type { Ask } from "../../ports.ts";
import type { claudeFiles } from "./steerFiles.ts";
import { withFiles } from "./steerFiles.ts";

const option = S.Struct({
  label: S.String,
  description: S.optionalKey(S.String),
});

const options = (items: readonly (typeof option.Type)[]) =>
  items.map(({ label, description }) => ({
    label,
    description: description ?? "",
  }));

const codex = S.is(
  S.Struct({
    threadId: S.String,
    turnId: S.String,
    questions: S.Array(
      S.Struct({
        id: S.String,
        header: S.String,
        question: S.String,
        options: S.optionalKey(S.NullOr(S.Array(option))),
        isOther: S.optionalKey(S.Boolean),
        isSecret: S.optionalKey(S.Boolean),
      }),
    ),
  }),
);

const completed = S.is(
  S.Struct({
    delivery: S.Literal("async"),
    questions: S.Array(
      S.Struct({
        title: S.String,
        options: S.optionalKey(S.NullOr(S.Array(S.String))),
      }),
    ),
  }),
);

const resolved = S.is(S.Struct({ requestId: S.Union([S.String, S.Int]) }));

export function codexQuestions(
  ask: Ask | undefined,
  send: (value: S.JsonObject) => void,
) {
  const pending = new Map<string | number, () => void>();
  const seen = new Set<string>();

  return {
    request(
      id: string | number,
      params: S.Json | undefined,
      thread: string,
      turn: string,
    ) {
      if (
        !ask ||
        !thread ||
        !turn ||
        !codex(params) ||
        params.threadId !== thread ||
        params.turnId !== turn ||
        pending.has(id)
      )
        return false;
      const qs = params.questions;

      if (
        qs.some((q) => q.isSecret || !q.id.trim()) ||
        new Set(qs.map((q) => q.id)).size !== qs.length
      )
        return false;

      try {
        const { close } = ask(
          qs.map((q) => ({
            question: q.question,
            header: q.header,
            options: options(q.options ?? []),
            multiple: false,
            custom: !q.options?.length || q.isOther !== false,
          })),
          async (answers) => {
            if (!pending.delete(id))
              throw Error("Codex cancelled this question.");
            send({
              id,
              result: {
                answers: Object.fromEntries(
                  (answers ?? []).map(({ values, files }, i) => [
                    qs[i].id,
                    {
                      answers: files.length
                        ? [withFiles(values.join(", "), files)]
                        : [...values],
                    },
                  ]),
                ),
              },
            });
          },
        );

        pending.set(id, close);

        return true;
      } catch {
        return false;
      }
    },
    resolve(params: S.Json | undefined) {
      if (!resolved(params)) return;
      pending.get(params.requestId)?.();
      pending.delete(params.requestId);
    },
    message(id: string, item: S.Json) {
      if (!ask || !completed(item)) return false;

      if (seen.has(id)) return true;

      try {
        ask(
          item.questions.map((q) => ({
            header: "",
            question: q.title,
            options: (q.options ?? []).map((label) => ({
              label,
              description: "",
            })),
            custom: true,
            multiple: false,
          })),
        );
        seen.add(id);

        return true;
      } catch {
        return false;
      }
    },
    asked: () => seen.size > 0,
  };
}

const control = S.is(
  S.Struct({
    type: S.String,
    request_id: S.String,
    request: S.optionalKey(S.Json),
  }),
);

const claude = S.is(
  S.Struct({
    subtype: S.Literal("can_use_tool"),
    tool_name: S.Literal("AskUserQuestion"),
    input: S.Struct({
      questions: S.Array(
        S.Struct({
          header: S.String,
          question: S.String,
          multiSelect: S.Boolean,
          options: S.Array(option),
        }),
      ),
    }),
  }),
);

export function claudeQuestions(
  ask: Ask | undefined,
  folder: ReturnType<typeof claudeFiles>,
  write: (line: string) => void,
  permission?: import("../../ports.ts").RequestPermission,
) {
  const pending = new Map<string, () => void>();

  return (event: S.Json) => {
    if (!control(event)) return;
    const { request_id: id, request } = event;

    if (event.type === "control_cancel_request") {
      pending.get(id)?.();
      pending.delete(id);

      return;
    }

    if (event.type !== "control_request" || pending.has(id)) return;

    const respond = (result: S.JsonObject) =>
      write(
        JSON.stringify({
          type: "control_response",
          response: { subtype: "success", request_id: id, response: result },
        }) + "\n",
      );

    const deny = (message: string) => respond({ behavior: "deny", message });

    if (!claude(request)) {
      try {
        const cancel = claudeApproval(permission, request, (result) => {
          if (!pending.delete(id))
            throw Error("Claude cancelled this request.");
          respond(result);
        });

        if (cancel) {
          pending.set(id, cancel);

          return;
        }
      } catch {
        return deny("Permission request unavailable.");
      }

      return deny("Interactive permission unavailable.");
    }

    if (!ask) return deny("Interactive questions unavailable.");
    const qs = request.input.questions;

    if (new Set(qs.map((q) => q.question)).size !== qs.length)
      return deny("Duplicate question.");

    try {
      const items = qs.map((q) => ({
        header: q.header,
        question: q.question,
        multiple: q.multiSelect,
        custom: true,
        options: options(q.options),
      }));

      const { close } = ask(items, async (answers) => {
        const pairs = await Promise.all(
          (answers ?? []).map(async (answer, i) => [
            qs[i].question,
            await folder.prepare(answer.values.join(", "), answer.files),
          ]),
        );

        if (!pending.delete(id)) throw Error("Claude cancelled this question.");

        if (!answers) return deny("The user dismissed the question.");
        respond({
          behavior: "allow",
          updatedInput: {
            questions: qs.map((q, i) => ({
              header: q.header,
              question: q.question,
              multiSelect: q.multiSelect,
              options: items[i].options,
            })),
            answers: Object.fromEntries(pairs),
          },
        });
      });

      pending.set(id, close);
    } catch {
      deny("Invalid or expired questions.");
    }
  };
}
