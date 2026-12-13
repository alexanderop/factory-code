import {
  type Model,
  Msg,
  projectOf,
  environmentOf,
  githubAvailable,
  usesDirect,
  send,
  set,
} from "./model.ts";
import {
  localFactoryReady,
  permitted,
  projectFactory,
  providerName,
} from "./contracts.ts";
import { type H, ui, type Icon } from "./ui.ts";
import "./environments.css";

export function runPicker(h: H, m: Model) {
  const { icon } = ui(h),
    p = projectOf(m),
    env = environmentOf(m);
  const local = m.runner === "local",
    github = m.runner === "github",
    direct = usesDirect(m);
  const f = local ? p.factory : projectFactory(p);
  const unavailable = local
    ? !localFactoryReady(p)
    : !env?.capabilities[p.id]?.factoryReady;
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
        icon(local ? "Monitor" : "Cloud", 15),
        h.span.class("truncate").children(name),
        icon("ChevronDown", 13),
      ),
    github
      ? h.span.class("line").children(icon("Workflow", 14), "Published factory")
      : h.select
          .attr("aria-label", "Workflow")
          .value(direct ? "direct" : "factory")
          .disabled(m.busy)
          .on("change", (e) => Msg.Workflow({ value: e.value }))
          .children(
            f &&
              h.option
                .attr("value", "factory")
                .selected(!direct)
                .disabled(unavailable)
                .children(
                  f.name + (unavailable ? " · unavailable" : " factory"),
                ),
            h.option
              .attr("value", "direct")
              .selected(direct)
              .children("Direct agent"),
          ),
    h.span.class("tool-spacer"),
    h.small
      .class("truncate")
      .children(
        local ? "New worktree" : github ? p.actionsRepo : env?.projects[p.id],
      ),
  );
}
export function environments(h: H, m: Model) {
  const { button, icon, row } = ui(h),
    p = projectOf(m),
    f = projectFactory(p),
    env = m.data.environments.find((e) => e.id === m.envId);
  const selected = m.runner;
  const setup = () =>
    button("Add environment", Msg.Configure({ id: "" }), "Plus", "btn");
  const entry = (
    id: string,
    name: string,
    detail: string,
    ic: Icon,
    action: Msg,
    disabled = false,
  ) =>
    h.button
      .class(
        "target-entry",
        m.modal === "Run on" && selected === id && "current",
      )
      .attr("aria-label", name)
      .disabled(m.busy || disabled)
      .on("click", action)
      .children(
        icon(ic, 18),
        h.span(h.strong(name), h.small(detail)),
        m.modal === "Run on" && selected === id
          ? icon("Check")
          : icon("ChevronRight"),
      );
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
          (localFactoryReady(p) ? "Factory or direct agent" : "Direct agent") +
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
        h.div
          .class("target-help")
          .children(
            h.strong("Factory unavailable"),
            h.p(p.factoryProblem),
            button(
              "Refresh",
              send({ _tag: "Refresh", id: p.id }),
              "RefreshCw",
              "plain",
            ),
          ),
      !configure &&
        p.factory?.warning &&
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
      h.div
        .class("actions")
        .children(
          !configure &&
            button(
              "Manage environments",
              set("modal", "Environments"),
              "Settings2",
              "plain",
            ),
          setup(),
        ),
    );
  }
  if (m.modal === "GitHub setup")
    return h.div(
      row("Repository", p.actionsRepo ?? ""),
      row("Workflow", f?.dispatch?.workflow ?? "factory.yml"),
      row(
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
    return h.div
      .class("targets")
      .children(
        row("Environment", connection?.name ?? ""),
        row("Endpoint", connection?.url ?? ""),
        row(
          "Checkout",
          plan.project + " · " + plan.branch + " @ " + plan.head.slice(0, 10),
        ),
        row(
          "Workflow",
          plan.direct ? "Direct agent · No factory stages" : plan.factory,
        ),
        row(
          "Agent",
          providerName(plan.provider) + (plan.model ? " · " + plan.model : ""),
        ),
        row("Model access", plan.modelAccess),
        row(
          "Runner instructions",
          plan.instructionSource || "None supplied by Factory Code",
        ),
        h.div.class("issue-preview").children(m.draft),
        h.p(
          "Only this request and run settings go to the runner. It uses its own checkout and credentials. Agent usage may incur costs. Changes stay on that machine.",
        ),
        h.div
          .class("actions")
          .children(
            button("Cancel", Msg.Close()),
            button(
              "Start remote run",
              send({ _tag: "StartRunner", token: plan.token }),
              "ArrowUpRight",
              "btn primary",
              m.busy || !m.online || !connection,
            ),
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
      h.div
        .class("actions")
        .children(
          button("Cancel", set("modal", "Environments")),
          button(
            "Disconnect",
            send({ _tag: "DeleteRunner", environment: env.id }),
            "Trash2",
            "btn danger",
            m.busy,
          ),
        ),
    );
  const field = (
    key: "envName" | "envUrl" | "envToken" | "envAlias",
    title: string,
    placeholder: string,
  ) =>
    h.label.class("field").children(
      title,
      h.input
        .class("input")
        .attrs({ "aria-label": title, placeholder, autocomplete: "off" })
        .value(m[key])
        .on("input", (e) => set(key, e.value)),
    );
  return h.div
    .class("targets")
    .children(
      env
        ? h.div(
            row("Environment", env.name),
            row("Endpoint", env.url),
            row("Token variable", env.tokenKey),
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
      h.div
        .class("actions")
        .children(
          env &&
            button(
              "Remove",
              set("modal", "Disconnect environment"),
              "Trash2",
              "plain",
            ),
          env?.projects[p.id] &&
            button(
              "Unlink project",
              send({
                _tag: "BindRunner",
                environment: env.id,
                project: p.id,
                alias: "",
              }),
              undefined,
              "btn",
              m.busy,
            ),
          button(
            m.busy
              ? "Checking…"
              : env
                ? "Verify and link"
                : "Verify and connect",
            send(
              env
                ? {
                    _tag: "BindRunner",
                    environment: env.id,
                    project: p.id,
                    alias: m.envAlias,
                  }
                : {
                    _tag: "ConnectRunner",
                    name: m.envName,
                    url: m.envUrl,
                    tokenKey: m.envToken,
                    project: p.id,
                    alias: m.envAlias,
                  },
            ),
            "Check",
            "btn primary",
            m.busy || !m.online || !m.envAlias.trim(),
          ),
        ),
    );
}
