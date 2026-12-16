import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeModule from "node:module";
import * as NodeTimersPromises from "node:timers/promises";
import { workspace, local } from "./sandbox.mjs";

const args = process.argv.slice(2);
if (["--version", "--help", "debug"].includes(args[0])) process.exit(0);
if (args[0] !== "exec" || !args.includes("--json"))
  throw Error("Scripted sessions require Codex and Factory defaults.");
const home = process.env.MINI_LINEAR_HOME;
const cwd = NodeFS.realpathSync(".");
const gitDir = NodeChildProcess.execFileSync(
  "git",
  ["rev-parse", "--path-format=absolute", "--git-common-dir"],
  {
    encoding: "utf8",
  },
).trim();
if (
  !home ||
  !cwd.startsWith(NodeFS.realpathSync(home) + NodePath.sep) ||
  !cwd.includes(NodePath.sep + "worktrees" + NodePath.sep) ||
  !NodeFS.realpathSync(gitDir).startsWith(NodeFS.realpathSync(local) + NodePath.sep) ||
  !NodeFS.existsSync(NodePath.join(gitDir, "mini-linear-sandbox"))
)
  throw Error("Use a fresh Mini Linear sandbox worktree.");
let input = "";
for await (const chunk of process.stdin) input += chunk;
const task = input.split("Current task:").at(-1);
const history = input.split("Conversation and prior handoffs").at(-1).split("Current task:")[0];
const turn = history.split(/^User · (?:[^\n]*? · )?request · /m).at(-1);
const request = turn
  .split(/^(?:Assistant|User) · /m)[0]
  .trim()
  .toLowerCase();
const decisions = task
  .split("\n")
  .filter((line) => line.startsWith('[{"key":'))
  .flatMap((line) => JSON.parse(line));
const decision = (key) => decisions.find((d) => d.key === key);
const choice = (key) => decision(key)?.choices[0];
const scenarios = {
  bug: {
    label: "Fix point totals",
    description: "Reproduce the 47-point total and fix it to show 35.",
  },
  feature: {
    label: "Add label search",
    description: "Choose how search matches issue labels.",
  },
  refactor: {
    label: "Refactor priority sorting",
    description: "Keep the current order and test ties.",
  },
  theme: {
    label: "Verify dark mode",
    description: "Test the existing toggle and reload in Chromium without editing files.",
  },
};
const chosen = Object.keys(scenarios).find(
  (key) => scenarios[key].label === choice("demo-scenario"),
);
const dark = /\bdark[ -]?mode\b/.test(request);
const requested = dark
  ? undefined
  : request.includes("[bug]")
    ? "bug"
    : request.includes("[refactor]")
      ? "refactor"
      : /\[(?:feature|rework|retry|guard|slow)\]|\blabel search\b/.test(request)
        ? "feature"
        : undefined;
const kind = chosen ?? requested;
const guard = !chosen && request.includes("[guard]");
const pstack = task.includes('Local factory "PStack"');
const guardHelp =
  "The guardrail demo requires Mini Linear’s project hook. Start a new thread in mini-linear and select Project factory to run [guard].";
const send = (data) => console.log(JSON.stringify(data));
const item = (type, data) => send({ type, item: data });
function reply(text, outcome) {
  const suffix = pstack && outcome ? "\nPSTACK_OUTCOME=" + outcome : "";
  item("item.completed", { type: "agent_message", text: text + suffix });
}
if (task.includes("Return ONLY a JSON array")) {
  const verdict = turn.match(/Verdict: (PASS|REWORK|BLOCKED)/g)?.at(-1);
  const number = task.includes("conditions for intake in order")
    ? { bug: 1, refactor: 2, feature: 3, theme: 3 }[
        turn.match(/Route: (bug|refactor|feature|theme)\./)?.[1]
      ]
    : verdict === "Verdict: PASS"
      ? 3
      : verdict === "Verdict: REWORK"
        ? 2
        : 1;
  reply(JSON.stringify([number]));
  process.exit(0);
}
const stage = / · stage ([\w-]+) · worker /.exec(task)?.[1];
if (!stage || !/Local factory "(Mini Linear|PStack)"/.test(task))
  throw Error("Choose Project factory or PStack in Mini Linear.");
const pause = Number(process.env.MINI_LINEAR_DELAY ?? 1100);
const rework = !chosen && request.includes("[rework]");
const again = turn.includes("Verdict: REWORK");
function matchStyle(text) {
  const positive = text
    .toLowerCase()
    .replace(
      /\b(?:no|not|without|avoid|disable|don't use|do not use)\s+(?:any\s+)?(?:partial|substring)\b/g,
      "exact",
    )
    .replace(/\b(?:no|not|without|avoid|disable|don't use|do not use)\s+exact\b/g, "partial");
  const exact = /\b(?:exact(?:ly)?|(?:whole|complete|full) (?:labels?|words?|match(?:es)?))\b/.test(
    positive,
  );
  const partial = /\b(?:partial(?:ly)?|substrings?|contains)\b/.test(positive);
  if (exact !== partial) return exact ? "Exact only" : "Partial matches";
}
const answer = decision("label-match");
const selected = choice("label-match");
const typed = matchStyle(answer?.text ?? "");
const style =
  choice("label-confirm") ??
  (answer
    ? selected && typed && selected !== typed
      ? undefined
      : (selected ?? typed)
    : matchStyle(request));
const exact = style === "Exact only";
const file = "src/board.ts";
const tests = "tests/board.test.ts";
const read = (path) => NodeFS.readFileSync(path, "utf8");
const seeded = read(file).includes("sum + issue.points + 1");

function update(path, content) {
  if (content === read(path)) return;
  NodeFS.writeFileSync(path, content);
  item("item.completed", {
    type: "file_change",
    id: crypto.randomUUID(),
    changes: [{ path, kind: "update" }],
    status: "completed",
  });
}
async function run(command, argv, allowFailure = false) {
  const call = {
    type: "command_execution",
    id: crypto.randomUUID(),
    command: [command, ...argv].join(" "),
  };
  item("item.started", call);
  const proc = NodeChildProcess.spawn(command, argv, {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      CI: "true",
      NO_COLOR: "1",
      MINI_LINEAR_TEST_PORT: String(28000 + (process.pid % 10000)),
    },
  });
  let output = "";
  const collect = (data) => {
    output = (output + data).slice(-6000);
    item("item.updated", { ...call, aggregated_output: output });
  };
  proc.stdout.on("data", collect);
  proc.stderr.on("data", collect);
  const stop = () => proc.kill("SIGTERM");
  process.once("SIGTERM", stop);
  const code = await new Promise((ok, fail) => {
    proc.once("error", fail);
    proc.once("close", ok);
  });
  process.off("SIGTERM", stop);
  if (code === null) process.exit(1);
  item("item.completed", {
    ...call,
    aggregated_output: output,
    exit_code: code,
    status: code ? "failed" : "completed",
  });
  if (code && !allowFailure) throw Error(call.command + " failed. " + output.slice(-2200));
  return code;
}
const labelQuestion = {
  header: "Label search",
  question: "How should labels match your search?",
  decisionKey: "label-match",
  options: [
    {
      label: "Partial matches",
      recommended: true,
      description: "Typing des finds Design.",
    },
    {
      label: "Exact only",
      description: "Require the full label, ignoring case.",
    },
  ],
};
async function clarify(question) {
  const require = NodeModule.createRequire(NodePath.join(workspace, "package.json"));
  const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js");
  const raw = args.find((arg) => arg.startsWith("mcp_servers.factory_code.args="));
  const options = JSON.parse(raw.slice(raw.indexOf("=") + 1));
  if (
    options[0] !== NodePath.join(workspace, "server/adapters/agents/agent-tools.ts") ||
    !options.includes("questions")
  )
    throw Error("Factory questions unavailable");
  const client = new Client({ name: "mini-linear", version: "1" });
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: options }));
    const answer = await client.callTool({
      name: "ask_user",
      arguments: {
        questions: [question],
      },
    });
    if (answer.isError) throw Error(answer.content[0]?.text);
  } finally {
    await client.close();
  }
}
const themeCheck = ["test:browser", "--grep", "switch themes"];
const themeResult =
  "The phone viewport test switched to dark mode and kept it after reload. No files changed.";
const plans = {
  theme:
    "Verify the existing dark mode toggle and persistence after reload in a phone viewport. Leave the source unchanged.",
  feature:
    "Search labels using " +
    (exact ? "exact" : "partial") +
    " case-insensitive matches. Preserve title, description and ID search.",
  bug: "Restore the visible points total to 35 by summing each estimate once.",
  refactor: "Extract priority ranking and preserve newest-first tie breaking.",
};
const plan = plans[kind];
const progress = "Scripted worker · " + stage + " · " + (kind ?? "choose a scenario");
item("item.completed", {
  type: "agent_message",
  phase: "commentary",
  text: progress,
});
await NodeTimersPromises.setTimeout(pause);
if (
  stage === "intake" &&
  !chosen &&
  request.includes("[slow]") &&
  !task.includes("Continue this same stage")
)
  await NodeTimersPromises.setTimeout(45000);
switch (stage) {
  case "intake": {
    if (guard && pstack) {
      reply(guardHelp, "blocked");
      break;
    }
    await run("git", ["status", "--short"]);
    if (!chosen && (!requested || seeded !== (requested === "bug"))) {
      const options = seeded ? [scenarios.bug] : [scenarios.feature, scenarios.refactor];
      if (dark) options.unshift(scenarios.theme);
      const context = dark
        ? "Mini Linear already has dark mode. Use the moon beside your profile."
        : seeded
          ? "mini-linear-bug has an intentional points error. Use mini-linear for feature and refactor demos."
          : "Use mini-linear-bug for the points bug.";
      await clarify({
        header: "Scripted playground",
        decisionKey: "demo-scenario",
        question:
          context +
          " Which scripted check would you like to run? For custom work, stop this run and use a regular Factory session with a real agent.",
        options,
        custom: false,
      });
      reply("Waiting for a playground scenario. No changes made.");
      break;
    }
    if (kind === "feature" && !guard && !style) {
      await clarify(
        answer
          ? {
              ...labelQuestion,
              decisionKey: "label-confirm",
              question:
                "I couldn’t determine the match style from your reply. Which of these two modes should the demo use?",
              custom: false,
            }
          : labelQuestion,
      );
      reply("Waiting for your label search choice.");
      break;
    }
    reply(
      "Route: " + kind + ". " + plan,
      {
        theme: "investigation",
        feature: "feature",
        bug: "reproduce",
        refactor: "contract",
      }[kind],
    );
    break;
  }
  case "investigation":
    await run("pnpm", ["install", "--frozen-lockfile"]);
    await run("pnpm", themeCheck);
    reply(themeResult);
    break;
  case "contract":
  case "reproduce": {
    await run("pnpm", ["install", "--frozen-lockfile"]);
    const code = await run("pnpm", ["test"], true);
    if (Boolean(code) !== seeded) throw Error("Unexpected baseline. Check the command output.");
    reply(
      seeded
        ? "The seeded board returns 47 instead of 35. Each issue contributes an extra point."
        : "Priority order and ID tie-breaking are covered by the baseline tests.",
      "approval_required",
    );
    break;
  }
  case "feature":
    reply(plan, "significant");
    break;
  case "plan":
  case "approve":
    if (kind === "theme") {
      reply(
        plan +
          " Run a production build and the focused Chromium test." +
          (seeded ? " The separate points bug stays in place." : ""),
      );
      break;
    }
    reply(
      guard
        ? "Attempt a harmless probe file inside the protected factory folder. Expect a hook denial."
        : "### Proposed change\n" +
            plan +
            "\n\n- Update board logic and regression tests.\n- Run Vitest and the production build.\n- Review the diff." +
            (pstack ? "" : "\n- Run browser checks."),
    );
    break;
  case "build": {
    if (guard) {
      if (pstack) {
        console.error(guardHelp);
        process.exit(1);
      }
      NodeFS.writeFileSync("factory/guard-probe.txt", "Scripted hook check\n", {
        flag: "wx",
      });
      reply("Wrote the sandbox guard probe.");
      break;
    }
    if (!chosen && request.includes("[retry]") && !again && !task.includes("manual retry"))
      throw Error("Intentional interruption. Use Retry stage to continue.");
    await run("pnpm", ["install", "--frozen-lockfile"]);
    if (kind === "theme") {
      reply("Installed dependencies for the existing theme test. No source edits needed.");
      break;
    }
    let code = read(file);
    let test;
    if (kind === "bug") {
      code = code.replace("sum + issue.points + 1", "sum + issue.points");
      test = "expect(estimate(seed().slice(0, 2))).toBe(5);";
    } else if (kind === "refactor") {
      if (!code.includes("function rank("))
        code = code
          .replace(
            "export function byPriority",
            "function rank(issue: Issue) { return priorities.indexOf(issue.priority); }\nexport function byPriority",
          )
          .replace(
            "priorities.indexOf(a.priority) - priorities.indexOf(b.priority)",
            "rank(a) - rank(b)",
          );
      test =
        "expect(seed().reverse().sort(byPriority).slice(1, 4).map(i => i.id)).toEqual([109, 105, 103]);";
    } else {
      if (!rework || again) {
        code = exact
          ? code.replace(
              "return fields.some",
              "if (issue.label.toLowerCase() === query.trim().toLowerCase()) return true;\n  return fields.some",
            )
          : code.replace(
              "[issue.title, issue.description,",
              "[issue.label, issue.title, issue.description,",
            );
      }
      test =
        'expect(matches(seed()[0], "RESEARCH")).toBe(true);\n  expect(matches(seed()[0], "rese")).toBe(' +
        !exact +
        ");";
    }
    update(file, code);
    if (!read(tests).includes("playground regression"))
      update(tests, read(tests) + '\nit("playground regression", () => {\n  ' + test + "\n});\n");
    reply(
      rework && !again
        ? "Added the regression case first. Verification should expose the missing implementation."
        : plan + " Regression coverage added.",
    );
    break;
  }
  case "verify": {
    if (kind === "theme") {
      await run("pnpm", ["build"]);
      reply("Production build passed. Theme check follows in Visual QA. Verdict: PASS");
      break;
    }
    const failed = await run("pnpm", ["test"], true);
    if (failed) {
      const redo = rework && !again;
      reply(
        redo
          ? "The new regression test fails. Implement label matching. Verdict: REWORK"
          : "Tests failed. Inspect the command output. Verdict: BLOCKED",
        redo ? "rework" : "blocked",
      );
    } else {
      await run("pnpm", ["build"]);
      reply("Unit tests and production build passed. Verdict: PASS", "passed");
    }
    break;
  }
  case "review": {
    await run("git", ["diff", "--check"]);
    await run("git", ["diff", "--stat"]);
    reply(
      "Whitespace check passed. Inspect the diff for semantic correctness. Verdict: PASS",
      "passed",
    );
    break;
  }
  case "visual":
    if (kind === "theme") {
      await run("pnpm", themeCheck);
      reply(themeResult + " Verdict: PASS");
      break;
    }
    await run("pnpm", ["test:browser"]);
    reply("Desktop and phone browser flows passed. No manual visual sign-off. Verdict: PASS");
    break;
  case "accept":
    if (kind === "theme") {
      reply(themeResult + " The production build passed. The points total was outside this check.");
      break;
    }
    reply(
      "### Local handoff\n" +
        plan +
        "\n\nTests, build, diff checks and Chromium flows passed. Inspect Changes before accepting. Run pnpm dev in this worktree to try it.",
    );
    break;
  case "deliver":
    if (kind === "theme") {
      reply(themeResult + " Use the moon beside your profile to try it.");
      break;
    }
    reply(
      "Local patch ready. " +
        plan +
        " Inspect Changes or run pnpm dev in the worktree. Nothing published.",
    );
    break;
  case "blocked":
    reply(
      guard && pstack
        ? guardHelp
        : "The scripted check could not verify the patch. Inspect the failed command.",
    );
    break;
  default:
    throw Error("Unsupported scripted stage " + stage);
}
