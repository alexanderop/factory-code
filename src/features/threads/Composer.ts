import { Schema } from "effect";
import { Button, Icon } from "../../components/controls.ts";
import { Select } from "../../components/Select.ts";
import {
  Msg,
  set,
  send,
  type Model,
  projectOf,
  usesDirect,
  environmentOf,
  githubAvailable,
} from "../../app/model.ts";
import {
  Action,
  projectFactory,
  Provider,
  providerName,
  type Run,
} from "../../../shared/contracts.ts";
import { TextInput, type H, focus, statusLabel } from "../../app/ui.ts";
import { setupSuggestion } from "../studio/setup.ts";
import { runPicker } from "../environments/view.ts";

export function Composer(h: H, m: Model, r: Run | undefined) {
  const p = projectOf(m);

  const waiting = r?.status === "waiting",
    running = r?.status === "running";

  const locked =
    (r?.provider === "example" || !!r?.remote) && !waiting && !running;

  const provider = r?.provider ?? m.provider;

  if (r && (r.cloud || locked)) {
    const source = r.cloud
      ? "GitHub Actions"
      : (r.remote?.name ?? "Local demo");

    return h.div.class("bottom").children(
      h.div.class("stream").children(
        h.div.class("demo-end apart").children(
          h.span(source + " · " + statusLabel(r)),
          Button(h, {
            label: "New thread",
            onClick: Msg.New({ id: p.id }),
            icon: "Plus",
          }),
        ),
      ),
    );
  }

  const github = !r && m.runner === "github",
    env = !r ? environmentOf(m) : undefined;

  const cloud = !r && m.runner !== "local";
  const skill = !r && !cloud && setupSuggestion(m.draft);

  const blocked =
    !r &&
    (github
      ? !githubAvailable(p)
      : cloud
        ? !env
        : !!p.problem && !p.factoryProblem);

  const workflow = r?.factory ?? p.factory;

  return h.div.class("bottom").children(
    h.div.class("stream").children(
      h.div.class("composer").children(
        !r && runPicker(h, m),
        skill &&
          h.button
            .class("skill-suggestion")
            .disabled(m.busy || blocked)
            .on("click", Msg.Design({ scope: "project" }))
            .children(
              Icon(h, "Workflow", 15),
              h.strong(skill),
              h.span("Design a local factory for this project"),
            ),
        h.textarea
          .key(r?.id ?? "new")
          .onMount(focus({}))
          .attrs({
            rows: "2",
            placeholder: github
              ? projectFactory(p)?.dispatch
                ? "Describe a task for the workflow…"
                : "Describe a new GitHub issue or enter #123…"
              : waiting
                ? "Add a note to your decision…"
                : running
                  ? "Agent is working…"
                  : r
                    ? "Send a follow-up…"
                    : !cloud && !(p.inherited ? p.localFactory : p.factory)
                      ? "Describe a task or try “Set up a local factory that runs tests before review”"
                      : "Describe a task…",
            "aria-label": waiting ? "Approval note" : "Message",
          })
          .disabled(running || blocked || (cloud && m.busy))
          .value(waiting ? m.note : m.draft)
          .on("input", (e) => set(waiting ? "note" : "draft", e.value))
          .on(
            "keydown",
            (e) =>
              e.key === "Enter" && !e.shift && !e.composing && !waiting
                ? Msg.Submit()
                : undefined,
            { preventDefault: true },
          ),
        h.div.class("toolbar").children(
          !!r &&
            workflow?.path &&
            Button(h, {
              label: workflow.name,
              onClick: set("section", "Blueprint"),
              icon: "Workflow",
              variant: "plain",
              className: "factory-link",
            }),
          github &&
            h.span
              .class("line")
              .children(
                Icon(h, "GitBranch", 14),
                m.busy
                  ? "Checking GitHub…"
                  : (projectFactory(p)?.dispatch?.workflow ?? "factory:go") +
                      " · Default branch",
              ),
          h.span.class("tool-spacer"),
          !github && Icon(h, provider === "example" ? "Box" : "Terminal", 15),
          github
            ? false
            : r
              ? h.span(providerName(provider))
              : Select(h, {
                  key: "provider",
                  props: {
                    label: "Provider",
                    disabled: m.busy,
                    value: m.provider,
                    options: (usesDirect(m)
                      ? ["codex", "claude-code"]
                      : ["factory", "codex", "claude-code"]
                    ).map((value) => ({
                      value,
                      label: providerName(value),
                      disabled:
                        !!env &&
                        value !== "factory" &&
                        !env.capabilities[p.id]?.agents.includes(value),
                    })),
                  },
                  onEmit: {
                    Changed: ({ value }) =>
                      Msg.Provider({
                        provider: Schema.decodeUnknownSync(Provider)(value),
                      }),
                  },
                }),
          !github &&
            !r &&
            provider !== "factory" &&
            TextInput(h, "model", "Default model", m.model),

          running && r
            ? Button(h, {
                label: "Stop",
                onClick: send(Action.cases.Stop.make({ id: r.id })),
                icon: "Square",
                className: "stop",
              })
            : waiting
              ? h.small.class("note-hint").children("Optional")
              : Button(h, {
                  label: github
                    ? "Review cloud run"
                    : env
                      ? "Review remote run"
                      : "Send request",
                  onClick: Msg.Submit(),
                  icon: cloud ? "ArrowUpRight" : "ArrowUp",
                  variant: cloud ? "primary" : "icon",
                  className: cloud ? "" : "send",
                  disabled: blocked || !m.online || m.busy || !m.draft.trim(),
                }),
        ),
      ),
      h.div.class("under").children(
        Button(h, {
          label: github ? (p.actionsRepo ?? p.name) : (r?.branch ?? p.branch),
          onClick: set("modal", "Workspace"),
          icon: "GitBranch",
          variant: "plain",
        }),
        h.span
          .class("line")
          .children(
            Icon(h, cloud || r?.remote ? "Cloud" : "Monitor", 13),
            github
              ? "GitHub Actions"
              : (r?.remote?.name ??
                  env?.name ??
                  (r ? "Local worktree" : "Local")),
          ),
      ),
    ),
  );
}
