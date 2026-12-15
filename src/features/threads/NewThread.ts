import { runnerTrust } from "./runnerTrust.ts";
import { preview } from "../studio/runPath.ts";
import { Component, Mount } from "@effect/ui";
import { Effect } from "effect";
import { modelOptions } from "../../../shared/models.ts";
import { groupKey } from "../../../shared/sidebar.ts";
import { Button, Icon } from "../../components/controls.ts";
import {
  Msg,
  set,
  send,
  type Model,
  projectOf,
  baseProject,
  draftFields,
  usesDirect,
  environmentOf,
  githubAvailable,
} from "../../app/model.ts";
import {
  Action,
  localFactoryReady,
  runnerTrusted,
  projectFactory,
  scratchId,
} from "../../../shared/contracts.ts";
import type { H } from "../../app/ui.ts";

// The probe always measures one line, independent of the visible heading layout.
const fitHeadline = Mount.make("FitProjectHeading", {}, (probe: HTMLElement) =>
  Effect.gen(function* () {
    const heading = probe.parentElement;

    if (!heading) return Component.noop;
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const measure = () =>
          heading.toggleAttribute(
            "data-stacked",
            probe.scrollWidth > heading.clientWidth,
          );

        const observer = new ResizeObserver(measure);
        observer.observe(probe);
        observer.observe(heading);
        measure();

        return observer;
      }),
      (observer) =>
        Effect.sync(() => {
          observer.disconnect();
          heading.removeAttribute("data-stacked");
        }),
    );

    return Component.noop;
  }),
);

export function NewThread(h: H, m: Model) {
  const p = projectOf(m);
  const visible = m.data.projects.filter((item) => !item.profile?.archived);
  const cloud = m.runner === "github";

  const env = environmentOf(m);

  return h.div.class("welcome").children(
    h.div.class("welcome-body").children(
      m.draftGroup &&
        h.strong(
          "New thread in " +
            (m.data.runs.find(
              (r) => !r.archived && groupKey(r) === m.draftGroup,
            )?.organization?.group ?? "a removed group"),
        ),
      !cloud &&
        !env &&
        !usesDirect(m) &&
        p.factory &&
        preview(
          h,
          p.factory,
          localFactoryReady(p) &&
            (!p.factory.sketchcastRunner || runnerTrusted(p)),
        ),
      !cloud &&
        !env &&
        !usesDirect(m) &&
        !localFactoryReady(p) &&
        h.p
          .class("problem")
          .children(
            p.factoryProblem ||
              p.factory?.warning ||
              "Choose an allowed factory environment.",
          ),
      !cloud &&
        !env &&
        !usesDirect(m) &&
        p.factory?.sketchcastRunner &&
        runnerTrust(h, p, m.busy),
      h.h2.children(
        cloud
          ? "Run on GitHub Actions"
          : env
            ? "Run on " + env.name
            : p.id === scratchId
              ? "What should we work on?"
              : [
                  h.span
                    .class("headline-probe")
                    .attr("aria-hidden", "true")
                    .onMount(fitHeadline({}))
                    .children(
                      "What should we build in ",
                      h.strong.attr("data-project", p.name),
                      "?",
                    ),
                  h.span
                    .class("build-label")
                    .children("What should we build in "),
                  h.span.class("build-short").children("What should we build?"),
                  h.button
                    .class("draft-project")
                    .attrs({
                      type: "button",
                      "aria-label": "Switch project",
                      title: p.name,
                      "aria-haspopup": "dialog",
                    })
                    .on("click", set("modal", "New thread in"))
                    .children(h.span(p.name)),
                  h.span.class("build-label").children("?"),
                ],
      ),
      p.id !== scratchId &&
        m.data.scratch &&
        !cloud &&
        !env &&
        h.button
          .class("scratch-link")
          .attrs({ type: "button", "aria-label": "No project" })
          .on("click", Msg.New({ id: scratchId, group: m.draftGroup }))
          .children("or start without a project"),
      p.id === scratchId &&
        h.div.class("choices").children(
          visible.length > 4
            ? Button(h, {
                label: "Choose project",
                icon: "Folder",
                variant: "plain",
                onClick: set("modal", "New thread in"),
              })
            : visible.map((project) =>
                Button(h, {
                  label: project.name,
                  variant: "plain",
                  onClick: Msg.New({ id: project.id, group: m.draftGroup }),
                  icon: project.folder ? "Folder" : "FolderGit2",
                }),
              ),
          Button(h, {
            label: "Add project",
            variant: "plain",
            onClick: set("modal", "Add project"),
            icon: "FolderPlus",
          }),
        ),
    ),
  );
}

export function DraftActions(h: H, m: Model) {
  const p = projectOf(m);
  const cloud = m.runner === "github";
  const env = environmentOf(m);
  const direct = usesDirect(m);

  const agent =
    m.provider !== "factory" && m.provider !== "example"
      ? m.provider
      : m.data.providers.includes("codex")
        ? "codex"
        : "claude-code";

  return h.div.class("draft-extras stream").children(
    h.p
      .class("muted")
      .children(
        p.folder
          ? p.id === scratchId
            ? "Start in a new local folder without Git. You can turn it into a project later."
            : "Work directly in this folder. Threads in this project share the same files."
          : cloud
            ? projectFactory(p)?.dispatch
              ? "Send a task to the published workflow. Review the request before starting."
              : "Describe a task to create an issue or enter an existing issue number like #123. Review the request before GitHub applies factory:go."
            : env
              ? direct
                ? "A direct agent will use the remote checkout without running factory stages."
                : "Review the remote checkout before sending your request."
              : p.factoryProblem && !p.inherited
                ? direct
                  ? "Direct agent skips the unavailable project factory."
                  : "Fix the project factory or explicitly choose Direct agent."
                : !direct && p.factory?.builtIn
                  ? "PStack selects a playbook during intake. Expect about 2 calls for an investigation or 6–7 for implementation. Questions and retries can add cost."
                  : direct && p.factory
                    ? "Work directly with an agent in a new local worktree."
                    : p.factory
                      ? "New runs follow the " +
                        p.factory.name +
                        (p.inherited ? " global blueprint." : " blueprint.")
                      : "This repository opens in direct agent mode.",
      ),
    !cloud &&
      !env &&
      p.instructionSource &&
      Button(h, {
        label: p.instructionSource + " CLAUDE.md",
        onClick: set("modal", "Workspace"),
        icon: "FileCode2",
        variant: "plain",
      }),
    h.div.class("draft-links").children(
      !env &&
        !cloud &&
        h.div.class("draft-actions").children(
          p.id !== scratchId &&
            !p.example &&
            Button(h, {
              label: "Project design",
              icon: "Palette",
              variant: "plain",
              onClick: Msg.OpenSurface({ tab: "Design" }),
            }),
          m.data.providers.includes(agent) &&
            Button(h, {
              label: "Open draft terminal",
              icon: "Terminal",
              variant: "plain",
              disabled: m.busy || !m.online,
              onClick: send(
                Action.cases.Start.make({
                  draftShell: true,
                  project: p.id,
                  revision: p.revision,
                  from: "",
                  direct: true,
                  prompt: "Terminal draft",
                  model: m.provider === agent ? m.model : "",
                  ...modelOptions(m.effort, m.speed),
                  provider: agent,
                  ...(m.draftPermission
                    ? { permission: m.draftPermission }
                    : undefined),
                  ...draftFields(m),
                }),
              ),
            }),
          !p.folder &&
            Button(h, {
              label: "Worktree options",
              icon: "GitBranch",
              variant: "plain",
              onClick: set("modal", "Worktrees"),
            }),
          !p.folder &&
            Button(h, {
              label: "Automations",
              icon: "History",
              variant: "plain",
              onClick: set("modal", "Automations"),
            }),
        ),
      !p.folder &&
        h.div.class("draft-actions").children(
          Button(h, {
            label: (p.inherited ? p.localFactory : p.factory)
              ? "Edit project factory"
              : "Create project factory",
            onClick: Msg.EditLocal(),
            icon: "Workflow",
            variant: "plain",
          }),
          Button(h, {
            label: "Design with agent",
            onClick: Msg.Design({ scope: "project" }),
            icon: "MessageSquare",
            variant: "plain",
          }),
        ),
    ),
    !cloud &&
      !env &&
      p.factoryProblem &&
      !p.inherited &&
      h.div.class("direct-info").children(
        direct && p.factoryProblem,
        Button(h, {
          label: "Refresh factory",
          disabled: m.busy || !m.online,
          onClick: send(Action.cases.Refresh.make({ id: p.id })),
          icon: "RefreshCw",
          variant: "plain",
        }),
      ),
    p.factory?.builtIn &&
      baseProject(m).factoryProblem &&
      h.div.class("problem").children(
        "PStack is selected. The project factory could not load. ",
        baseProject(m).factoryProblem,
        Button(h, {
          label: "Refresh factory",
          icon: "RefreshCw",
          onClick: send(Action.cases.Refresh.make({ id: p.id })),
        }),
      ),
    !cloud &&
      !env &&
      direct &&
      p.factory &&
      h.div.class("direct-info").children(
        "Direct agent skips factory stages and gates. ",
        githubAvailable(p) &&
          Button(h, {
            label: "Use GitHub Actions",
            onClick: Msg.Target({ id: "github" }),
            icon: "Cloud",
            variant: "plain",
          }),
        p.factory.warning &&
          Button(h, {
            label: "View requirements",
            onClick: set("modal", "Run on"),
            icon: "CircleAlert",
            variant: "plain",
          }),
      ),
    !cloud &&
      !env &&
      p.problem &&
      !p.factoryProblem &&
      h.div.class("problem").children(
        Icon(h, "CircleAlert"),
        h.p(p.problem),
        !p.folder &&
          Button(h, {
            label: "Refresh",
            onClick: send(Action.cases.Refresh.make({ id: p.id })),
            icon: "RefreshCw",
          }),
      ),
  );
}
