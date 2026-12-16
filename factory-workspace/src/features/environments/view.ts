import { goalNotice } from "../threads/goals.ts";
import { goalCommand } from "../../../shared/goals.ts";
import { permissionNames } from "../../../shared/permissions.ts";
import { sizeLabel } from "../../../shared/uploads.ts";
import { Select } from "../../components/Select.ts";
import {
  Button,
  Icon,
  NavigationItem,
  Property,
  Actions,
  type IconName,
} from "../../components/controls.ts";
import {
  type Model,
  Msg,
  projectOf,
  baseProject,
  environmentOf,
  githubAvailable,
  usesDirect,
  send,
  set,
} from "../../app/model.ts";
import {
  Action,
  type FactoryPreference,
  localFactoryReady,
  permitted,
  projectFactory,
  providerName,
} from "../../../shared/contracts.ts";
import { TextInput, type H } from "../../app/ui.ts";
import "./environments.css";

export function transferPanel(h: H, m: Model) {
  if (!m.runnerTransfers.length) return false;

  return h.div.class("runner-transfers").children(
    m.runnerTransfers.map((item) => {
      const { name, destination, bytes, size, token } = item;

      return h.div
        .key(token)
        .class("runner-transfer")
        .children(
          h.div.children(
            h.strong
              .class("truncate")
              .children(
                destination +
                  " · " +
                  item.index +
                  " of " +
                  item.count +
                  " · " +
                  name,
              ),
            h.progress.attrs({
              "aria-label": "Sending " + name,
              max: String(size || 1),
              value: String(bytes),
            }),
            h.small(
              bytes === size
                ? "Waiting for receipt · " + sizeLabel(size)
                : sizeLabel(bytes) + " of " + sizeLabel(size),
            ),
          ),
          Button(h, {
            label: "Cancel transfer",
            onClick: Msg.CancelTransfer({ token }),
          }),
        );
    }),
  );
}

function localWorkflow(h: H, m: Model) {
  const p = baseProject(m);
  const d = m.data.defaults;
  const local = projectFactory(p);
  const saved = d.factories?.[p.id];

  const choice: FactoryPreference = usesDirect(m)
    ? "direct"
    : m.workflow === "pstack"
      ? "pstack"
      : projectOf(m).inherited
        ? "global"
        : "project";

  const automatic = p.inherited ? "global" : "project";
  const options = [];

  if (local || p.factoryProblem || choice === "project") {
    const ready = localFactoryReady({ ...p, factory: local ?? null });
    options.push({
      value: automatic === "project" ? "factory" : "project",
      label:
        (local?.name ?? "Factory") + (ready ? " factory" : " · unavailable"),
      disabled: !ready,
    });
  }

  if (d.factory || choice === "global")
    options.push({
      value: automatic === "global" ? "factory" : "global",
      label: (d.factory?.name ?? "Unavailable") + " · Global",
      disabled: !localFactoryReady({ ...p, factory: d.factory }),
    });
  options.push(
    { value: "pstack", label: "PStack · Built-in", disabled: !m.data.pstack },
    { value: "direct", label: "Direct agent" },
  );
  const pinned = saved === choice;

  return h.div.class("line", "workflow-choice").children(
    Select(h, {
      key: "workflow",
      props: {
        label: "Workflow",
        value: choice === automatic ? "factory" : choice,
        disabled: m.busy,
        options,
      },
      onEmit: { Changed: ({ value }) => Msg.Workflow({ value }) },
    }),
    Button(h, {
      label: pinned ? "Reset project default" : "Set as project default",
      icon: pinned ? "RotateCcw" : "Pin",
      variant: "plain",
      disabled:
        m.busy ||
        !m.online ||
        (!pinned && choice !== "direct" && !localFactoryReady(projectOf(m))),
      onClick: send(
        Action.cases.ProjectWorkflow.make({
          project: p.id,
          choice: pinned ? null : choice,
          revision: d.revision,
        }),
      ),
    }),
  );
}

export function runPicker(h: H, m: Model) {
  const p = projectOf(m),
    env = environmentOf(m);

  const local = m.runner === "local",
    github = m.runner === "github",
    direct = usesDirect(m);

  const f = projectFactory(p);

  const unavailable = !env?.capabilities[p.id]?.factoryReady;

  const name = local
    ? "Local"
    : github
      ? "GitHub Actions"
      : (env?.name ?? "Unavailable");

  return h.div.class("target-row").children(
    h.button
      .class("target-button", !local && "away")
      .attrs({ "aria-label": "Run on " + name, "aria-haspopup": "dialog" })
      .disabled(m.busy)
      .on("click", set("modal", "Run on"))
      .children(
        Icon(h, local ? "Monitor" : "Cloud", 15),
        h.span.class("truncate").children(name),
        Icon(h, "ChevronDown", 13),
      ),
    github
      ? h.span
          .class("line")
          .children(Icon(h, "Workflow", 14), "Published factory")
      : local
        ? localWorkflow(h, m)
        : Select(h, {
            key: "workflow",
            props: {
              label: "Workflow",
              value: direct ? "direct" : "factory",
              disabled: m.busy,
              options: [
                ...(f
                  ? [
                      {
                        value: "factory",
                        label:
                          (f?.name ?? "Factory") +
                          (unavailable ? " · unavailable" : " factory"),
                        disabled: unavailable,
                      },
                    ]
                  : []),
                { value: "direct", label: "Direct agent" },
              ],
            },
            onEmit: { Changed: ({ value }) => Msg.Workflow({ value }) },
          }),
    h.span.class("tool-spacer"),
    Button(h, {
      label: github ? (p.actionsRepo ?? p.name) : p.branch,
      onClick: set("modal", "Workspace"),
      icon: "GitBranch",
      variant: "plain",
    }),
    !github &&
      h.small
        .class("truncate")
        .children(local ? "New worktree" : env?.projects[p.id]),
  );
}

export function environments(h: H, m: Model) {
  const p = projectOf(m),
    f = projectFactory(p),
    env = m.data.environments.find((e) => e.id === m.envId);

  const selected = m.runner;

  const setup = () =>
    Button(h, {
      label: "Add environment",
      onClick: Msg.Configure({ id: "" }),
      icon: "Plus",
    });

  const entry = (
    id: string,
    name: string,
    detail: string,
    ic: IconName,
    action: Msg,
    disabled = false,
  ) =>
    NavigationItem(h, {
      label: name,
      detail,
      icon: ic,
      onClick: action,
      disabled: m.busy || disabled,
      current: m.modal === "Run on" && selected === id,
    });

  const recommended = (name: string) =>
    f?.environments?.recommend === name ? " · Recommended" : "";

  const configure = m.modal === "Environments";

  if (m.modal === "Run on" || configure) {
    const options = m.data.environments.filter(
      (e) => configure || (e.projects[p.id] && permitted(f, e.name)),
    );

    return h.div.class("targets").children(
      h.small(
        (configure ? "Connections for " : "Choose where to run · ") + p.name,
      ),
      !configure &&
        entry(
          "local",
          "Local",
          (p.factory?.sketchcastRunner
            ? "Project runner · Claude Code"
            : localFactoryReady(p)
              ? "Factory or direct agent"
              : "Direct agent") +
            " · This computer · Default" +
            recommended("local"),
          "Monitor",
          Msg.Target({ id: "local" }),
        ),
      githubAvailable(p) &&
        entry(
          "github",
          "GitHub Actions",
          p.actionsRepo + " · Published factory" + recommended("github"),
          "Cloud",
          configure
            ? set("modal", "GitHub setup")
            : Msg.Target({ id: "github" }),
        ),
      options.map((e) =>
        entry(
          e.id,
          e.name,
          (e.projects[p.id]
            ? e.projects[p.id] +
              " · " +
              (e.capabilities[p.id]?.factoryReady
                ? "Factory or direct agent"
                : "Direct agent") +
              " · " +
              (e.capabilities[p.id]?.modelAccess ?? "")
            : "Link this project") +
            (permitted(f, e.name)
              ? recommended(e.name)
              : " · Restricted by factory"),
          "Server",
          configure ? Msg.Configure({ id: e.id }) : Msg.Target({ id: e.id }),
        ),
      ),
      configure &&
        h.p(
          "Connections are shared across projects. Link each project to a checkout on the runner before use.",
        ),
      !configure &&
        p.factoryProblem &&
        !p.inherited &&
        h.div.class("target-help").children(
          h.strong("Factory unavailable"),
          h.p(p.factoryProblem),
          Button(h, {
            label: "Refresh",
            onClick: send(Action.cases.Refresh.make({ id: p.id })),
            icon: "RefreshCw",
            variant: "plain",
          }),
        ),
      !configure &&
        p.factory?.warning &&
        !p.factory.sketchcastRunner &&
        h.details
          .class("target-help")
          .children(
            h.summary("Local factory requirements"),
            h.p(p.factory.warning),
          ),
      !configure &&
        p.factory &&
        !permitted(p.factory, "local") &&
        h.p(
          "The project restricts local factory runs. Direct agent is still available.",
        ),
      Actions(h).children(
        !configure &&
          Button(h, {
            label: "Manage environments",
            onClick: set("modal", "Environments"),
            icon: "Settings2",
            variant: "plain",
          }),
        setup(),
      ),
    );
  }

  if (m.modal === "GitHub setup")
    return h.div(
      Property(h, "Repository", p.actionsRepo ?? ""),
      Property(h, "Workflow", f?.dispatch?.workflow ?? "factory.yml"),
      Property(
        h,
        "Trigger",
        f?.dispatch ? "workflow_dispatch · " + f.dispatch.input : "factory:go",
      ),
      h.p(
        "Detected from the project. Factory Code checks your GitHub CLI account and the published workflow when you review a request.",
      ),
    );

  if (m.modal === "Confirm remote run" && m.remotePlan) {
    const plan = m.remotePlan,
      connection = environmentOf(m);

    const mode = plan.permission ?? "standard";

    return h.div.class("targets").children(
      Property(h, "Environment", connection?.name ?? ""),
      Property(h, "Endpoint", connection?.url ?? ""),
      Property(
        h,
        "Checkout",
        plan.project + " · " + plan.branch + " @ " + plan.head.slice(0, 10),
      ),
      Property(
        h,
        "Workflow",
        plan.direct ? "Direct agent · No factory stages" : plan.factory,
      ),
      Property(
        h,
        "Agent",
        providerName(plan.provider) + (plan.model ? " · " + plan.model : ""),
      ),
      Property(h, "Model access", plan.modelAccess),
      Property(h, "Runner permissions", permissionNames[mode]),
      mode === "full" &&
        h.p
          .class("permission-high")
          .children(
            "Commands and edits can run beyond the runner workspace without routine prompts.",
          ),
      mode !== "standard" &&
        mode !== "full" &&
        h.p(
          "Pending approvals can show commands, paths and edits from this runner.",
        ),
      Property(
        h,
        "Runner instructions",
        plan.instructionSource || "None supplied by Factory Code",
      ),
      !!plan.attachments?.length &&
        Property(
          h,
          "Files sent to " + (connection?.name ?? "runner"),
          plan.attachments.map((f) => f.name).join(", "),
        ),
      goalNotice(h, m),
      plan.options?.nativeSessions &&
        h.p(
          "The runner will save provider sessions on its own machine and reuse them for compatible follow-ups.",
        ),
      plan.interactive &&
        Property(
          h,
          "Worker input",
          [
            mode !== "standard" ||
            goalCommand(m.draft) ||
            plan.options?.nativeSessions ||
            plan.options?.streamCodex
              ? "Codex app-server"
              : "Codex exec",
            mode !== "standard" ||
            goalCommand(m.draft) ||
            plan.options?.steerClaude
              ? "Claude streaming input"
              : "Claude standard input",
          ].join(" · "),
        ),
      h.div.class("issue-preview").children(m.draft),
      h.p(
        "The runner receives this request, selected files and run settings. It uses its own checkout and credentials. Agent usage may incur costs. Changes stay on that machine.",
      ),
      Actions(h).children(
        !m.busy && Button(h, { label: "Cancel", onClick: Msg.Close() }),
        Button(h, {
          label: m.busy ? "Starting…" : "Start remote run",
          onClick: send(Action.cases.StartRunner.make({ token: plan.token })),
          icon: "ArrowUpRight",
          variant: "primary",
          disabled: m.busy || !m.online || !connection,
        }),
      ),
    );
  }

  if (m.modal === "Disconnect environment" && env)
    return h.div(
      h.p(
        "Remove " +
          env.name +
          " from all projects? Existing threads stay in history. Remote files are untouched.",
      ),
      Actions(h).children(
        Button(h, { label: "Cancel", onClick: set("modal", "Environments") }),
        Button(h, {
          label: "Disconnect",
          onClick: send(
            Action.cases.DeleteRunner.make({ environment: env.id }),
          ),
          icon: "Trash2",
          className: "danger",
          disabled: m.busy,
        }),
      ),
    );

  const field = (
    key: "envName" | "envUrl" | "envToken" | "envAlias",
    title: string,
    placeholder: string,
  ) =>
    h.label
      .class("field")
      .children(
        title,
        TextInput(h, key, title, m[key], placeholder).attr(
          "autocomplete",
          "off",
        ),
      );

  return h.div.class("targets").children(
    env
      ? h.div(
          Property(h, "Environment", env.name),
          Property(h, "Endpoint", env.url),
          Property(h, "Token variable", env.tokenKey),
        )
      : h.div(
          h.p(
            "Connect a trusted Factory Code runner on another computer or a private cloud service. Start it with pnpm runner.",
          ),
          field("envName", "Environment name", "Mac Mini or AWS ECS"),
          field("envUrl", "Runner URL", "https://runner.example.com"),
          field("envToken", "Token variable", "FACTORY_CODE_TOKEN_TEAM"),
          h.small(
            "Enter the variable name only. Set it before launching Factory Code. Use HTTPS or an SSH tunnel to 127.0.0.1.",
          ),
        ),
    h.h4("Project · " + p.name),
    field("envAlias", "Remote project key", "Project key on the runner"),
    h.small(
      "Checks the connection and remote checkout without sending a task.",
    ),
    Actions(h).children(
      env &&
        Button(h, {
          label: "Remove",
          onClick: set("modal", "Disconnect environment"),
          icon: "Trash2",
          variant: "plain",
        }),
      env?.projects[p.id] &&
        Button(h, {
          label: "Unlink project",
          onClick: send(
            Action.cases.BindRunner.make({
              environment: env.id,
              project: p.id,
              alias: "",
            }),
          ),
          disabled: m.busy,
        }),
      Button(h, {
        label: m.busy
          ? "Checking…"
          : env
            ? "Verify and link"
            : "Verify and connect",
        onClick: send(
          env
            ? Action.cases.BindRunner.make({
                environment: env.id,
                project: p.id,
                alias: m.envAlias,
              })
            : Action.cases.ConnectRunner.make({
                name: m.envName,
                url: m.envUrl,
                tokenKey: m.envToken,
                project: p.id,
                alias: m.envAlias,
              }),
        ),
        icon: "Check",
        variant: "primary",
        disabled: m.busy || !m.online || !m.envAlias.trim(),
      }),
    ),
  );
}
