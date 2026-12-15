import type { Html } from "@effect/ui/html";
import { Schema as S } from "effect";
import {
  Examples,
  EvalAction,
  type BenchmarkTask,
  type Catalog,
  type Suite,
  type Trial,
} from "../../../shared/evaluations.ts";
import { Button, inputStyle } from "../../components/controls.ts";
import { Event, type Panel } from "./state.ts";

type H = Html.H<Event>;

export function parseExamples(m: Panel) {
  if (!m.cases.length) return { error: "" };
  const cases = [];

  for (const [index, c] of m.cases.entries()) {
    const n = index + 1;
    let args: unknown;

    try {
      args = JSON.parse(c.args);
    } catch {
      return {
        error: "Enter a JSON array of arguments for example " + n + ".",
      };
    }

    if (!Array.isArray(args))
      return {
        error: "Use a JSON array for example " + n + ", such as [2, 3].",
      };

    try {
      cases.push({ args, expected: JSON.parse(c.expected) });
    } catch {
      return {
        error:
          "Enter the expected JSON value for example " +
          n +
          ". Put quotes around strings.",
      };
    }
  }

  const { file, functionName } = m.fields;

  if (JSON.stringify(cases).length > 11500)
    return { error: "Shorten the examples to fit 11,500 characters." };

  if (new Set(cases.map((c) => JSON.stringify(c.args))).size !== cases.length)
    return { error: "Each example needs different arguments." };
  const examples = { file, export: functionName, cases };

  if (!S.is(Examples)(examples))
    return {
      error:
        "Enter a relative JS or TS file path and an exported function name.",
    };

  return { examples, error: "" };
}

export function editExamples(h: H, m: Panel, c: Catalog, suite: Suite) {
  const entry = suite.tasks.find((t) => t.id === m.fields.slug);
  const { examples, error } = parseExamples(m);

  return h.div.class("ev-form").children(
    Button(h, {
      variant: "plain",
      icon: "ArrowLeft",
      label: "Back to results",
      onClick: Event.Back(),
    }),
    h.div
      .class("ev-head")
      .children(h.h2("Edit examples"), h.p(entry?.title ?? "Task unavailable")),
    h.div
      .class("ev-box")
      .children(
        h.strong("Success criteria"),
        h.p(entry?.criteria ?? ""),
        editor(h, m, error),
      ),
    h.div.class("ev-line").children(
      h.p("Updates the task YAML. Saved runs keep their original examples."),
      Button(h, {
        label: "Save examples",
        variant: "primary",
        disabled: !!m.request || !examples || !entry,
        onClick: examples
          ? Event.Request({
              action: EvalAction.cases.EditExamples.make({
                suite: suite.id,
                task: m.fields.slug,
                revision: c.revision,
                examples,
              }),
            })
          : Event.Back(),
      }),
    ),
  );
}

export function editor(h: H, m: Panel, problem: string) {
  const input = (
    key: "file" | "functionName",
    label: string,
    placeholder: string,
  ) =>
    h.label.class("ev-field").children(
      label,
      h.input
        .class(inputStyle)
        .attrs({ "aria-label": label, placeholder, maxlength: "200" })
        .value(m.fields[key])
        .on("input", (e) => Event.Field({ name: key, value: e.value })),
    );

  return h.div.class("ev-examples").children(
    h.div.class("ev-line").children(
      h.strong(
        m.view === "Capture"
          ? "Automatic checks · optional"
          : "Automatic checks",
      ),
      Button(h, {
        label: "Add example",
        icon: "Plus",
        disabled: m.cases.length >= 12,
        onClick: Event.AddExample(),
      }),
    ),
    h.p(
      "Use a standalone JavaScript or TypeScript function. Include an input that triggers the bug and one that already works.",
    ),
    m.cases.length > 0 &&
      h.div.children(
        h.div
          .class("ev-pair")
          .children(
            input("file", "Module path", "src/checkout.ts"),
            input("functionName", "Exported function", "total"),
          ),
        m.cases.map((c, index) =>
          h.div.class("ev-case").children(
            h.div.class("ev-line").children(
              h.strong("Example " + (index + 1)),
              Button(h, {
                label: "Remove example " + (index + 1),
                variant: "icon",
                icon: "X",
                onClick: Event.RemoveExample({ index }),
              }),
            ),
            h.div.class("ev-pair").children(
              (["args", "expected"] as const).map((name) => {
                const label =
                  name === "args"
                    ? "Arguments (JSON array)"
                    : "Expected result (JSON)";

                return h.label.class("ev-field").children(
                  label,
                  h.input
                    .class(inputStyle)
                    .attrs({
                      "aria-label": label + " " + (index + 1),
                      placeholder: name === "args" ? "[24, 0]" : "0",
                    })
                    .value(c[name])
                    .on("input", (e) =>
                      Event.EditExample({ index, name, value: e.value }),
                    ),
                );
              }),
            ),
          ),
        ),
        problem && h.p.attr("role", "status").children(problem),
        !problem &&
          m.view === "Capture" &&
          h.p(
            "After saving, choose Check examples to try these inputs on two commits without running agents.",
          ),
      ),
  );
}

export function reviewExamples(
  h: H,
  tasks: readonly BenchmarkTask[],
  showPrompt = false,
) {
  return tasks.map(
    (t) =>
      t.examples &&
      h.div.class("ev-case").children(
        h.strong(t.title + " · " + t.base.slice(0, 8)),
        showPrompt && h.p(t.prompt),
        h.p(t.examples.file),
        t.examples.cases.map((c) =>
          h.code(
            t.examples?.export +
              "(" +
              c.args.map((arg) => JSON.stringify(arg)).join(", ") +
              ") → " +
              JSON.stringify(c.expected),
          ),
        ),
      ),
  );
}

export function calibration(h: H, m: Panel, c: Catalog, suite: Suite) {
  const tasks = suite.tasks.filter((t) => t.examples);

  return h.div.class("ev-form").children(
    Button(h, {
      variant: "plain",
      icon: "ArrowLeft",
      label: "Back to results",
      onClick: Event.Back(),
    }),
    h.div
      .class("ev-head")
      .children(
        h.h2("Check examples"),
        h.p(
          "Does each example catch the original bug? Compare the pinned starting commit with HEAD " +
            c.head.slice(0, 8) +
            ". Uncommitted edits are excluded.",
        ),
      ),
    h.div
      .class("ev-box")
      .children(
        h.strong("Local replay · No agents or model charges"),
        reviewExamples(h, tasks),
        h.p(
          "Run only code you trust. Each example executes the named function in a separate context. Imports and project dependencies are unavailable.",
        ),
        tasks.length !== suite.tasks.length &&
          h.p("Tasks without examples are skipped."),
      ),
    h.div.class("ev-line").children(
      h.strong(
        tasks.length + " of " + suite.tasks.length + " tasks with examples",
      ),
      Button(h, {
        label: "Run examples locally",
        icon: "Play",
        variant: "primary",
        disabled: !!m.request || tasks.length > 30 || !tasks.length,
        onClick: Event.Request({
          action: EvalAction.cases.Calibrate.make({
            revision: c.revision,
            suite: suite.id,
          }),
        }),
      }),
    ),
    tasks.length > 30 &&
      h.p("Split the suite into groups of up to 30 example tasks."),
  );
}

export function checks(h: H, t: Trial, task: BenchmarkTask) {
  return (
    t.checks?.map((check, i) => {
      const c = task.examples?.cases[i];

      return (
        c &&
        h.div
          .class("ev-check-result")
          .children(
            h.strong
              .class(check.passed ? "Passed" : "Failed")
              .children((check.passed ? "✓ " : "× ") + "Example " + (i + 1)),
            h.code("Inputs " + JSON.stringify(c.args)),
            h.code("Expected " + JSON.stringify(c.expected)),
            !check.passed && h.code("Received " + check.actual),
          )
      );
    }) ?? []
  );
}

export function guidance(
  h: H,
  groups: readonly (readonly Trial[])[],
  same: boolean,
) {
  const [before, after] = groups.map((row) => row[0]);

  if (!before?.checks || !after?.checks)
    return h.p(
      "Both commits need results before these examples can be compared.",
    );

  const caught = before.checks.filter(
    (c, i) => !c.passed && after.checks?.[i]?.passed,
  ).length;

  const broken = after.checks.some((c) => !c.passed);

  return h.div
    .class("ev-guidance")
    .children(
      h.strong(
        same
          ? "Same starting and ending commit"
          : broken
            ? "Review the expected output"
            : caught
              ? "Caught the original behavior"
              : "Both versions pass",
      ),
      h.p(
        same
          ? "Choose a commit from before the fix to measure the difference."
          : broken
            ? "At least one example fails on HEAD. Check the expectation or investigate the current implementation."
            : caught
              ? caught +
                " of " +
                before.checks.length +
                " examples failed before and pass now." +
                (before.checks.length > caught
                  ? " Keep the others as controls."
                  : " Add a case that already works to guard against regressions.")
              : "Try a boundary case that failed before the fix. These inputs alone cannot distinguish the two versions.",
      ),
    );
}
