import { Mount } from "@effect/ui";
import { Effect, Queue, Schema as S, Stream } from "effect";
import { Action, type Run } from "../../../shared/contracts.ts";
import { Msg, send, type Model, activeDraft } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button, inputStyle, Actions } from "../../components/controls.ts";
import { Select } from "../../components/Select.ts";
import { layoutOf } from "../terminal/layout.ts";

const suggestions = [
  "Review the changes and flag potential regressions.",
  "Run the relevant tests and fix any failures.",
  "Explain how this project is organized.",
  "Make a step-by-step plan and wait for approval before editing files.",
];

export function completion(text: string, r?: Run) {
  if (text.length < 3 || text.length > 300 || text.includes("\n")) return "";

  const queries =
    r?.entries
      .slice(Math.max(r.sideChat?.start ?? 0, r.entries.length - 60))
      .flatMap((e) => (e.kind === "request" ? [e.text] : []))
      .reverse() ?? [];

  const match = [...queries, ...suggestions].find(
    (s) =>
      s.length > text.length &&
      s.length < 320 &&
      !s.includes("\n") &&
      s.toLowerCase().startsWith(text.toLowerCase()),
  );

  return match?.slice(text.length) ?? "";
}

const voice = Mount.makeStream(
  "SpeechInput",
  { args: { owner: S.String } },
  (node: HTMLElement, { owner }) =>
    Stream.callback<Msg>(
      Effect.fnUntraced(function* (queue) {
        const Recognition =
          window.SpeechRecognition ?? window.webkitSpeechRecognition;

        const button = node.querySelector("button");
        const status = node.querySelector("small");

        if (!button || !status) return;

        if (!Recognition) {
          button.disabled = true;
          status.textContent = "Voice input unavailable in this browser.";

          return;
        }

        const recognition = new Recognition();
        recognition.lang = navigator.language;
        let active = false;
        recognition.onresult = (e) => {
          const text = e.results[0]?.[0]?.transcript;

          if (text) Queue.offerUnsafe(queue, Msg.InsertPrompt({ owner, text }));
        };

        recognition.onerror = (e) => {
          status.textContent = "Voice input failed · " + e.error;
        };

        recognition.onend = () => {
          active = false;
          button.textContent = "Dictate";
        };

        button.onclick = () => {
          if (active) {
            recognition.stop();

            return;
          }

          try {
            recognition.start();
            active = true;
            button.textContent = "Stop listening";
            status.textContent = "Listening…";
          } catch {
            status.textContent = "Check microphone access.";
          }
        };

        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            button.onclick = null;
            recognition.onresult = null;
            recognition.abort();
          }),
        );
      }),
    ),
);

const languages =
  "typescript javascript html vue css python bash json sql yaml diff go rust markdown java kotlin swift cpp csharp php ruby lua dart dockerfile ini powershell graphql".split(
    " ",
  );

export function contextUsage(h: H, m: Model, r: Run) {
  const reading =
    m.streaming[r.id]?.context ?? r.usage?.findLast((x) => x.context)?.context;

  const used = reading?.input;
  const total = reading?.contextWindow;

  return h.small
    .class("context-meter")
    .children(
      used === undefined
        ? "Context usage unavailable"
        : "Context · " +
            used.toLocaleString() +
            (total
              ? " / " +
                total.toLocaleString() +
                " tokens · " +
                Math.round((used * 100) / total) +
                "%"
              : " tokens"),
    );
}

export function promptPanel(h: H, m: Model, r?: Run) {
  const f = m.dailyForm;

  const change = (key: string, value: string) =>
    Msg.DailyForm({ values: { ...f, [key]: value } });

  const insert = (text: string, replace = false) =>
    Msg.InsertPrompt({ text, replace });

  const option = (label: string, text: string) =>
    Button(h, { label, variant: "plain", onClick: insert(text) });

  const plan = f.plan ?? "";
  const tasks = plan.split("\n");
  const code = f.code ?? "";
  const lang = f.language ?? "typescript";

  const fence = "`".repeat(
    Math.max(3, ...Array.from(code.matchAll(/`+/g), (x) => x[0].length + 1)),
  );

  const selected = m.panes[layoutOf(m).active]?.selection;
  const result = r?.entries.findLast((e) => e.kind === "result");

  const area = (key: string, title: string, value: string) =>
    h.textarea
      .class(inputStyle)
      .attrs({ "aria-label": title, rows: "4", placeholder: title })
      .value(value)
      .on("input", (e) => change(key, e.value));

  return h.div(
    h.h4("Suggested prompts"),
    Actions(h).children(suggestions.map((t) => option(t, t))),
    h.details.children(
      h.summary("Voice input"),
      h.p(
        "Your browser may send audio to its speech service. Dictation appends text for review.",
      ),
      h.div
        .onMount(voice({ owner: activeDraft(m) }))
        .children(
          h.button.class("plain").children("Dictate"),
          h.small.attr("role", "status"),
        ),
    ),
    h.details.children(
      h.summary("Insert code"),
      Select(h, {
        key: "language",
        props: {
          label: "Code language",
          framed: true,
          value: lang,
          options: languages.map((value) => ({ value, label: value })),
        },
        onEmit: { Changed: ({ value }) => change("language", value) },
      }),
      area("code", "Code to insert", code),
      Button(h, {
        label: "Insert code block",
        onClick: insert([fence + lang, code, fence, ""].join("\n")),
      }),
    ),
    h.details.children(
      h.summary("References"),
      h.p(
        "These references describe the source. They do not grant access to another host.",
      ),
      m.data.environments.flatMap((env) =>
        Object.entries(env.projects).map(([id, alias]) =>
          option(
            env.name + " / " + alias,
            "Environment: " +
              env.name +
              " · " +
              alias +
              " (" +
              (m.data.projects.find((p) => p.id === id)?.name ?? "project") +
              ")",
          ),
        ),
      ),
      m.attachments.map((file, i) =>
        option(
          "Insert " + file.name,
          "[Attachment " + (i + 1) + " · " + file.name + "]",
        ),
      ),
      selected &&
        option(
          "Quote shell selection",
          "> " + selected.split("\n").join("\n> "),
        ),
      h.p("Use Select region in the browser preview to attach part of a page."),
    ),
    h.h4("Plan"),
    Actions(h).children(
      Button(h, {
        label: "Plan before editing",
        onClick: insert(
          "Plan the following work as a Markdown checklist. Wait for my approval before making changes.\n" +
            m.draft,
          true,
        ),
      }),
      result &&
        Button(h, {
          label: "Use last reply",
          onClick: change("plan", result.text),
        }),
      Button(h, { label: "Use draft", onClick: change("plan", m.draft) }),
    ),
    area("plan", "Plan or Markdown checklist", plan),
    tasks.map((line, i) => {
      const check = /^(\s*[-*+] \[)([ xX])\]\s+(.+)/.exec(line);

      if (!check) return;

      return h.label.class("line").children(
        h.input
          .attrs({ type: "checkbox" })
          .checked(check[2] !== " ")
          .on("change", () =>
            change(
              "plan",
              tasks
                .map((v, n) =>
                  n === i
                    ? check[1] +
                      (check[2] === " " ? "x" : " ") +
                      "] " +
                      check[3]
                    : v,
                )
                .join("\n"),
            ),
          ),
        check[3],
      );
    }),
    Actions(h).children(
      r &&
        !r.remote &&
        !r.cloud &&
        !r.archived &&
        Button(h, {
          label: "Save plan",
          onClick: send(
            Action.cases.Plan.make({
              id: r.id,
              before: r.planText ?? "",
              text: plan,
            }),
          ),
        }),
      plan &&
        option(
          "Implement plan",
          "Implement the unchecked steps in this plan.\n" + plan,
        ),
    ),
  );
}
