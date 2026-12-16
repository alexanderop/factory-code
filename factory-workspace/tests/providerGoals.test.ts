import { expect, it } from "vitest";
import {
  claudeGoal,
  codexGoal,
} from "../server/adapters/agents/providerGoals.ts";
import type { ThreadGoal, GoalProgress } from "../shared/goals.ts";
import type { Agent } from "../server/ports.ts";

function fixture(provider: ThreadGoal["provider"]) {
  const initial: ThreadGoal = {
    provider,
    objective: "Check tests",
    token: "attempt",
    turn: 3,
    status: "active",
    checks: 1,
    lastCheck: "",
    tokens: 42,
    seconds: 7,
  };

  const events: GoalProgress[] = [];

  const report: Parameters<Agent>[4] = (
    _line,
    _card,
    _proposal,
    _pull,
    detail,
  ) => {
    if (detail?.goal) events.push(detail.goal);
  };

  return { initial, report, events };
}

it("only counts Codex updates for the requested thread and objective, including a budget stop", () => {
  const { initial, report, events } = fixture("codex");
  const loop = codexGoal(initial, report);

  const goal = {
    threadId: "A",
    objective: "Check tests",
    status: "paused",
    tokensUsed: 0,
    timeUsedSeconds: 0,
  };

  expect(loop.update({ goal }, "A")).toBe(true);
  expect(loop.update({ goal: { ...goal, status: "complete" } }, "B")).toBe(
    false,
  );
  expect(
    loop.update(
      { goal: { ...goal, objective: "Other", status: "complete" } },
      "A",
    ),
  ).toBe(false);
  expect(loop.update({ goal: { ...goal, tokensUsed: "unknown" } }, "A")).toBe(
    false,
  );
  expect(events).toHaveLength(0);
  loop.update({ goal: { ...goal, status: "active", tokensUsed: 20 } }, "A");
  expect(loop.active()).toBe(true);
  loop.update(
    {
      goal: {
        ...goal,
        status: "budgetLimited",
        tokensUsed: 50,
        timeUsedSeconds: 4,
      },
    },
    "A",
  );
  loop.finishTurn();
  expect(loop.active()).toBe(false);
  expect(events.at(-1)).toEqual({
    status: "budgetLimited",
    tokens: 92,
    seconds: 11,
    checks: 2,
    lastCheck: "",
  });
});

const acknowledgment = {
  type: "assistant",
  message: {
    model: "<synthetic>",
    content: [{ text: "Goal set: Check tests" }],
  },
};

const success = { type: "result", subtype: "success" };

it("ignores ordinary text and nested Claude feedback even when it quotes a goal check", () => {
  const { initial, report, events } = fixture("claude-code");
  const loop = claudeGoal(initial, report);

  const message = {
    type: "user",
    message: { content: "Stop hook feedback:\n[Check tests]: Retry" },
  };

  loop.observe(message);
  loop.observe({ ...message, isSynthetic: true, parent_tool_use_id: "child" });
  loop.observe({ ...acknowledgment, parent_tool_use_id: "child" });
  loop.observe(success);
  expect(loop.finish()).toBe(false);
  expect(events).toHaveLength(0);
});

it("keeps a failed Claude check distinct from an orderly loop ending", () => {
  const { initial, report, events } = fixture("claude-code");
  const loop = claudeGoal(initial, report);
  loop.observe(acknowledgment);
  loop.observe({
    type: "user",
    isSynthetic: true,
    message: {
      content: "Stop hook feedback:\n[Check tests]: " + "x".repeat(1500),
    },
  });
  loop.observe({ type: "system", key: "stop-hook-error" });
  loop.observe(success);
  expect(loop.finish()).toBe(false);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    status: "active",
    checks: 2,
    lastCheck: "x".repeat(1000),
  });
});
