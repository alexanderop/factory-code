import { Predicate, Schema as S } from "effect";
import type { ThreadGoal, GoalProgress } from "../../../shared/goals.ts";
import type { Agent } from "../../ports.ts";

type Report = Parameters<Agent>[4];

const native = S.is(
  S.Struct({
    goal: S.Struct({
      threadId: S.String,
      objective: S.String,
      status: S.Literals([
        "active",
        "complete",
        "paused",
        "blocked",
        "budgetLimited",
        "usageLimited",
      ]),
      tokensUsed: S.Int,
      timeUsedSeconds: S.Int,
    }),
  }),
);

export function codexGoal(initial: ThreadGoal, report: Report) {
  let active = false,
    checks = initial.checks;

  let latest: GoalProgress = initial;

  function notify() {
    report("", undefined, undefined, undefined, { goal: latest });
  }

  return {
    active: () => latest.status === "active",
    update(data: S.Json | undefined, threadId: string) {
      if (
        !native(data) ||
        data.goal.threadId !== threadId ||
        data.goal.objective !== initial.objective
      )
        return false;
      const goal = data.goal;

      if (!active && goal.status === "paused") return true;
      active = true;
      latest = {
        checks,
        status: goal.status,
        tokens: initial.tokens + goal.tokensUsed,
        seconds: initial.seconds + goal.timeUsedSeconds,
        lastCheck: "",
      };
      notify();

      return true;
    },
    finishTurn() {
      checks++;
      latest = { ...latest, checks };
      notify();
    },
  };
}

const claudeEvent = S.is(
  S.Struct({
    type: S.String,
    parent_tool_use_id: S.optionalKey(S.NullOr(S.String)),
    isSynthetic: S.optionalKey(S.Boolean),
    key: S.optionalKey(S.String),
    subtype: S.optionalKey(S.String),
    content: S.optionalKey(S.String),
    is_error: S.optionalKey(S.Boolean),
    message: S.optionalKey(
      S.Struct({
        model: S.optionalKey(S.String),
        content: S.Union([
          S.String,
          S.Array(S.Struct({ text: S.optionalKey(S.String) })),
        ]),
      }),
    ),
  }),
);

// Claude reports unsuccessful evaluations as synthetic user messages.
// A clean result ends the loop but does not distinguish success from an
// impossible criterion, so do not mark it as independently verified.
export function claudeGoal(initial: ThreadGoal, report: Report) {
  let checks = initial.checks,
    acknowledged = false,
    finished = false,
    problem = false,
    lastCheck = initial.lastCheck;

  function update(status: GoalProgress["status"]) {
    report("", undefined, undefined, undefined, {
      goal: {
        status,
        checks,
        lastCheck,
        tokens: initial.tokens,
        seconds: initial.seconds,
      },
    });
  }

  return {
    observe(raw: S.Json) {
      if (!claudeEvent(raw) || raw.parent_tool_use_id) return false;
      const content = raw.message?.content;

      const text = Predicate.isString(content)
        ? content
        : content?.map((item) => item.text ?? "").join("");

      if (
        raw.type === "assistant" &&
        raw.message?.model === "<synthetic>" &&
        text === "Goal set: " + initial.objective
      ) {
        acknowledged = true;

        return true;
      }

      const prefix = "Stop hook feedback:\n[" + initial.objective + "]: ";

      if (raw.type === "user" && raw.isSynthetic && text?.startsWith(prefix)) {
        checks++;
        lastCheck = text.slice(prefix.length, prefix.length + 1000);
        update("active");

        return true;
      }

      if (
        raw.type === "system" &&
        (raw.key === "stop-hook-error" ||
          raw.content?.startsWith("Goal cleared after an unrecoverable error"))
      )
        problem = true;

      if (raw.type === "result" && !raw.is_error && raw.subtype === "success")
        finished = true;

      return false;
    },
    finish() {
      if (problem || !acknowledged || !finished) return false;
      checks++;
      update("ended");

      return true;
    },
  };
}
