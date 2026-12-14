import { runnerTrust } from "./runnerTrust.ts";
import { preview } from "../studio/runPath.ts";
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
  promptExample,
  scratchId,
} from "../../../shared/contracts.ts";
import type { H } from "../../app/ui.ts";

export function NewThread(h: H, m: Model) {
  const p = projectOf(m);
  const cloud = m.runner === "github";

  const env = environmentOf(m),
    direct = usesDirect(m);

  const agent =
    m.provider !== "factory" && m.provider !== "example"
      ? m.provider
      : m.data.providers.includes("codex")
        ? "codex"
        : "claude-code";

  return h.div.class("welcome scroll").children(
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
      h.h2(
        cloud
          ? "Run on GitHub Actions"
          : env
            ? "Run on " + env.name
            : "What should we work on?",
      ),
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
                : !direct && p.factory?.builtIn
                  ? "PStack chooses a playbook based on your request. You can review each step as it runs."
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
      h.div.class("choices").children(
        m.data.projects.map((project) =>
          Button(h, {
            label: project.name,
            variant: "plain",
            onClick: Msg.New({ id: project.id, group: m.draftGroup }),
            icon: project.folder ? "Folder" : "FolderGit2",
            selected: project.id === p.id,
          }),
        ),
        m.data.scratch &&
          Button(h, {
            label: "No project",
            variant: "plain",
            icon: "Folder",
            selected: p.id === scratchId,
            onClick: Msg.New({ id: scratchId, group: m.draftGroup }),
          }),
        Button(h, {
          label: "Add project",
          variant: "plain",
          onClick: set("modal", "Add project"),
          icon: "Plus",
        }),
      ),
      h.div.class("draft-links").children(
        !env &&
          !cloud &&
          h.div.class("draft-actions").children(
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
      p.factory?.builtIn &&
        baseProject(m).factoryProblem &&
        h.div
          .class("problem")
          .children(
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
        p.factoryProblem &&
        !p.inherited &&
        h.div.class("direct-info").children(
          "The project factory could not load. Direct agent is available. ",
          Button(h, {
            label: "View requirements",
            onClick: set("modal", "Run on"),
            icon: "CircleAlert",
            variant: "plain",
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
      p.example &&
        !env &&
        !cloud &&
        h.button
          .class("example")
          .disabled(m.busy)
          .on(
            "click",
            send(
              Action.cases.Start.make({
                ...draftFields(m),
                provider: "example",
                project: p.id,
                prompt: promptExample,
                model: "",
                revision: p.revision,
                from: "",
              }),
            ),
          )
          .children(
            Icon(h, "Play", 17),
            h.div(
              h.strong("Run the offline example"),
              h.small("Fix duplicate todos · No model credits"),
            ),
            Icon(h, "ArrowUpRight", 15),
          ),
    ),
  );
}
