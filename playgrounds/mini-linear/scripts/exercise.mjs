import * as NodeAssert from "node:assert/strict";
import { factoryModule } from "./sandbox.mjs";

const { sourceRevision } = await factoryModule("shared/factorySelection.ts");
const { visibleStatus } = await factoryModule("shared/factoryRun.ts");

export async function exercise(origin, act, project, broken) {
  async function settled(id) {
    const abort = new AbortController();
    try {
      const events = await fetch(origin + "/api/events", {
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(90000)]),
      });
      let buffer = "";
      for await (const chunk of events.body.pipeThrough(new TextDecoderStream())) {
        buffer += chunk;
        const frames = buffer.split("\n\n");
        buffer = frames.pop();
        for (const frame of frames) {
          if (!frame.startsWith("data: ")) continue;
          const state = JSON.parse(frame.slice(6));
          const run = state.runs.find((r) => r.id === id);
          if (run && run.status !== "running") return run;
        }
      }
      throw Error("No run snapshot");
    } finally {
      abort.abort();
    }
  }
  async function scenario(
    prompt,
    source = "project",
    path = prompt.includes("[bug]") ? broken : project,
    typed = "",
  ) {
    const theme = prompt === "lets add dark mode";
    const add = await act("Add", {
      path,
    });
    const p = add.state.projects.find((p) => p.id === add.id);
    NodeAssert.ok(!p.problem && !p.factoryProblem, p.problem || p.factoryProblem);
    const { id } = await act("Start", {
      project: p.id,
      revision: p.revision,
      from: "",
      direct: false,
      provider: "factory",
      model: "",
      prompt,
      factorySelection: {
        source,
        revision: sourceRevision(p, add.state.defaults, source, add.state.pstack),
      },
    });
    if (prompt.includes("[slow]")) {
      await act("Stop", { id });
      NodeAssert.equal((await settled(id)).status, "cancelled");
      console.log(source, prompt, "cancelled");
      return;
    }
    const specified = prompt.includes("Exact matches only");
    const exact = specified || prompt.includes("[rework]") || typed === "Exact only";
    let retried = false;
    const stops = [];
    for (let i = 0; i < 6; i++) {
      const run = await settled(id);
      const { updated: version, stage, status, entries } = run;
      console.log(source, prompt, stage, status);
      const last = entries.at(-1)?.text;
      if (prompt.includes("[guard]") && source === "pstack") {
        NodeAssert.equal(visibleStatus(run), "blocked");
        NodeAssert.match(last, /Project factory/);
        NodeAssert.equal(run.diff, "");
        NodeAssert.ok(!entries.some((e) => e.stage === "build"));
        return;
      }
      if (prompt.includes("[guard]") && status !== "waiting") {
        NodeAssert.equal(status, "failed");
        NodeAssert.ok(
          entries.some((e) => e.hookStatus === "denied"),
          last,
        );
        console.log("Protected file denied as expected.");
        return;
      }
      if (status === "failed" && prompt.includes("[retry]") && !retried && stage === "build") {
        NodeAssert.match(last, /Intentional interruption/);
        retried = true;
        await act("RetryFactory", { id, version });
        continue;
      }
      if (status === "waiting") {
        stops.push(stage);
        const q = run.questions?.[0];
        if (theme && stage === "intake") {
          NodeAssert.equal(q?.items[0].decisionKey, "demo-scenario");
          NodeAssert.deepEqual(
            q.items[0].options.map((o) => o.label),
            ["Verify dark mode", "Fix point totals"],
          );
          NodeAssert.match(q.items[0].question, /already has dark mode/);
        }
        if (q) {
          NodeAssert.ok(!specified, "Intake repeated a decision supplied in the request");
          const text = q.items[0].decisionKey === "label-match" ? typed : "";
          await act("ReplyQuestion", {
            id,
            version,
            key: q.key,
            mode: "reply",
            token: "",
            answers: [{ choices: text ? [] : [exact ? 1 : 0], text, attachments: [] }],
          });
        } else await act("Answer", { id, version, approve: true, note: "" });
        continue;
      }
      NodeAssert.equal(status, "completed", last);
      NodeAssert.equal(stage, "deliver", last);
      if (theme) {
        NodeAssert.deepEqual(stops, ["intake", "plan", "accept"]);
        NodeAssert.equal(run.diff.trim(), "");
        NodeAssert.match(last, /dark mode/);
        return;
      }
      NodeAssert.ok(run.diff.includes("src/board.ts"));
      if (prompt.includes("[feature]"))
        NodeAssert.ok(
          run.diff.includes(exact ? "issue.label.toLowerCase() ===" : "[issue.label, issue.title"),
          "Expected the chosen label matching",
        );
      NodeAssert.equal(retried, prompt.includes("[retry]"));
      if (prompt.includes("[feature]")) NodeAssert.equal(stops.includes("intake"), !specified);
      if (source === "project") NodeAssert.deepEqual(stops.slice(-2), ["plan", "accept"]);
      if (prompt.includes("[rework]"))
        NodeAssert.equal(
          entries.filter((e) => e.kind === "running" && e.stage === "build").length,
          retried ? 3 : 2,
        );
      return;
    }
    throw Error("Too many stops");
  }
  await scenario("lets add dark mode", "project", broken);
  await scenario("[guard] Exercise the protected workflow", "pstack");
  await scenario("[feature] Add label search", "project", project, "Exact only");
  await scenario("[feature] Add label search. Exact matches only.", "pstack");
  await scenario("[feature] [rework] [retry] Add label search");
  await scenario("[bug] Correct the point total");
  await scenario("[refactor] Extract a priority rank helper");
  await scenario("[refactor] Extract a priority rank helper", "pstack");
  await scenario("[feature] [slow] Add label search");
  await scenario("[feature] Add label search", "pstack");
  await scenario("[guard] Exercise the protected workflow");
}
