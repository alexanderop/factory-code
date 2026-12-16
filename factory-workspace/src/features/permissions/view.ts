import { formatKey } from "../shortcuts/shortcuts.ts";
import { Schema as S } from "effect";
import { isAcpProvider } from "../../../shared/models.ts";
import { Action, type Run, providerName } from "../../../shared/contracts.ts";
import {
  PermissionMode,
  permissionNames,
  type PermissionChoice,
} from "../../../shared/permissions.ts";
import {
  Msg,
  send,
  selected,
  set,
  projectOf,
  type Model,
} from "../../app/model.ts";
import { focus, type H } from "../../app/ui.ts";
import {
  Button,
  Icon,
  Actions,
  Property,
  type IconName,
} from "../../components/controls.ts";
import { Select } from "../../components/Select.ts";
import { canChooseMode, threadMode, runnerModes } from "./state.ts";
import "./permissions.css";

const descriptions: Record<PermissionMode, string> = {
  standard:
    "Use the existing agent settings. Codex can write in the workspace. Claude accepts edits. Tool requests that need review are declined.",
  supervised:
    "Ask before commands and file changes that need approval. The provider can still allow read-only operations.",
  edits:
    "Allow workspace edits. The provider can ask before commands or access outside the workspace.",
  auto: "Let the provider review actions and request your input when needed. Requires provider support.",
  full: "Allow commands and edits beyond the workspace without routine prompts. Only use this with trusted code.",
};

const modeIcons: Record<PermissionMode, IconName> = {
  standard: "ShieldCheck",
  supervised: "Lock",
  edits: "PenLine",
  auto: "Sparkles",
  full: "LockOpen",
};

const summaries: Record<PermissionMode, string> = {
  standard: "Allow workspace edits. Decline approval requests.",
  supervised: "Ask before sensitive commands and edits.",
  edits: "Allow edits. Ask about other actions as needed.",
  auto: "Let the provider review routine actions.",
  full: "Run commands and edit files outside the workspace without routine prompts. Use only with trusted code.",
};

function summary(m: Model, mode: PermissionMode) {
  if (isAcpProvider(m.provider)) {
    if (mode === "standard")
      return "Decline permission requests from the agent.";

    if (mode === "supervised")
      return "Review permission requests from the agent.";
  }

  return summaries[mode];
}

export function permissionButton(h: H, m: Model) {
  if (!canChooseMode(m)) return false;
  const current = threadMode(m);

  const label =
    current === "standard" ? "Default permissions" : permissionNames[current];

  const description = summary(m, current);

  return h.button
    .class("permission-trigger", current === "full" && "permission-high")
    .attrs({
      type: "button",
      "aria-label": "Permissions",
      "aria-description": label + ". " + description,
      "aria-haspopup": "dialog",
      "aria-expanded": String(m.modal === "Permissions"),
      title:
        "Permissions · " +
        formatKey(m.mac, m.keys.permissions) +
        "\n" +
        description,
    })
    .disabled(m.busy)
    .on("click", set("modal", "Permissions"))
    .children(
      Icon(h, modeIcons[current], 15),
      label,
      Icon(h, "ChevronDown", 13),
    );
}

export function permissionReview(h: H, m: Model) {
  if (!canChooseMode(m)) return false;
  const current = threadMode(m);

  return h.div(
    Property(h, "Permissions", permissionNames[current]),
    current === "full" &&
      h.p.class("permission-high").children(descriptions.full),
  );
}

export function permissionsDialog(h: H, m: Model) {
  if (!canChooseMode(m))
    return h.p("Choose an agent thread that supports permissions.");
  const run = selected(m);
  const current = threadMode(m);

  const modes = runnerModes(m);

  const target =
    run?.remote?.name ??
    m.data.environments.find((e) => e.id === m.runner)?.name;

  const interrupt =
    run?.status === "running" && !run.remote && !run.queue?.items.length;

  const locked =
    run &&
    ((run.status === "running" && !interrupt) ||
      run.status === "waiting" ||
      !!run.queue?.items.length);

  return h.div.class("permission-list").children(
    target && h.strong("Runner · " + target),
    run &&
      h.p(
        "Applies to future turns of this thread, including automatic follow-ups.",
      ),
    !!m.data.managedModes &&
      !target &&
      h.p("Available modes are limited by managed policy."),
    isAcpProvider(m.provider) &&
      h.p(
        "ACP agents enforce their own sandbox. Default declines permission requests. Supervised lets you review requests sent by the agent.",
      ),
    interrupt &&
      h.p
        .class("permission-high")
        .children(
          "Changing mode stops this turn immediately. Send another message to continue with the new permissions.",
        ),
    run &&
      !run.remote &&
      current !== "standard" &&
      h.div(
        h.strong("Incoming tool requests"),
        h.p(
          "Effective immediately for new requests in this local thread. The agent can still perform operations its own policy permits.",
        ),
        Actions(h).children(
          (["rules", "ask", "deny"] as const).map((policy) =>
            Button(h, {
              label: {
                rules: "Apply rules",
                ask: "Always ask",
                deny: "Deny requests",
              }[policy],
              selected: (run.requestPolicy ?? "rules") === policy,
              disabled: m.busy || !m.online,
              onClick: send(
                Action.cases.SetPermission.make({
                  id: run.id,
                  mode: current,
                  expected: current,
                  policy,
                }),
              ),
            }),
          ),
        ),
      ),
    run &&
      !!run.toolRules?.length &&
      h.details(
        h.summary("Thread approval rules · " + run.toolRules.length),
        h.p(
          "Matches identical tool input and scope in this workspace. Changing mode clears these rules.",
        ),
        run.toolRules.map((rule) =>
          h.div(
            h.pre(rule.description),
            Actions(h).children(
              (["allow", "deny", "ask"] as const).map((decision) =>
                Button(h, {
                  label: { allow: "Allow", deny: "Deny", ask: "Remove rule" }[
                    decision
                  ],
                  disabled: rule.decision === decision || m.busy,
                  onClick: send(
                    Action.cases.SetPermission.make({
                      id: run.id,
                      mode: current,
                      expected: current,
                      editRule: { key: rule.key, decision },
                    }),
                  ),
                }),
              ),
            ),
          ),
        ),
      ),
    locked &&
      h.p
        .class("permission-high")
        .children(
          "Finish the current run and clear queued requests before changing permissions.",
        ),
    PermissionMode.literals
      .filter((mode) => !modes || modes.includes(mode) || mode === current)
      .map((mode) => {
        const description = run ? descriptions[mode] : summary(m, mode);

        const row = h.button
          .key(mode)
          .class(
            "permission-row",
            mode === current && "chosen",
            mode === "full" && "permission-high",
          )
          .attrs({
            type: "button",
            "aria-label": permissionNames[mode],
            "aria-description": description,
            "aria-pressed": String(mode === current),
          })
          .disabled(
            !!locked || m.busy || !m.online || (!!run && mode === current),
          )
          .on(
            "click",
            run
              ? send(
                  Action.cases.SetPermission.make({
                    id: run.id,
                    mode,
                    expected: current,
                    ...(interrupt
                      ? {
                          interruptTurn: run.entries.findLastIndex(
                            (e) => e.kind === "request",
                          ),
                        }
                      : undefined),
                  }),
                )
              : mode === current
                ? Msg.Close()
                : Msg.DraftPermission({ mode }),
          )
          .children(
            Icon(h, modeIcons[mode], 16),
            h.span(
              h.strong(
                (interrupt ? "Stop and switch to " : "") +
                  permissionNames[mode],
              ),
              h.small(description),
            ),
            mode === current && Icon(h, "Check", 16),
          );

        return !run && mode === current ? row.onMount(focus({})) : row;
      }),
    run &&
      h.p(
        "Selecting a mode enables the provider’s interactive connection. Factory gates and project actions keep their own rules.",
      ),
    !modes &&
      Button(h, {
        label: "Thread settings",
        variant: "plain",
        icon: "Settings2",
        onClick: set("modal", "Threads"),
      }),
  );
}

export function permissionSettings(h: H, m: Model) {
  const form = m.threadForm;
  const value = form.permissions ?? { mode: "standard", projects: {} };
  const project = projectOf(m);
  const local = m.data.projects.some((p) => p.id === project?.id);

  const available = m.data.managedModes ?? PermissionMode.literals;

  const options = available.map((mode) => ({
    value: mode,
    label: permissionNames[mode],
  }));

  function change(choice: string, override: boolean) {
    const projects = { ...value.projects };
    let mode = value.mode;

    if (!override) mode = S.decodeUnknownSync(PermissionMode)(choice);
    else if (choice)
      projects[project.id] = S.decodeUnknownSync(PermissionMode)(choice);
    else delete projects[project.id];

    return Msg.ThreadForm({
      form: { ...form, permissions: { mode, projects } },
    });
  }

  return h.div.class("permission-defaults").children(
    h.h4("New local threads"),
    h.p(
      "T3 Code starts with Full access. Factory Code keeps its existing permissions until you explicitly choose and save a different default. Project overrides and existing threads keep their settings.",
    ),
    Button(h, {
      label: "Use T3 Full access default",
      variant: "plain",
      disabled: value.mode === "full" || !available.includes("full"),
      onClick: change("full", false),
    }),
    Button(h, {
      label: "Use Factory default",
      variant: "plain",
      disabled: value.mode === "standard" || !available.includes("standard"),
      onClick: change("standard", false),
    }),
    h.label(
      "Permissions",
      Select(h, {
        key: "permission-default",
        props: {
          label: "Default permissions",
          framed: true,
          value: value.mode,
          options,
        },
        onEmit: { Changed: ({ value }) => change(value, false) },
      }),
    ),
    local &&
      h.label(
        "Override for " + project.name,
        Select(h, {
          key: "permission-project",
          props: {
            label: "Project permissions",
            framed: true,
            value: value.projects[project.id] ?? "",
            options: [{ label: "Use default", value: "" }, ...options],
          },
          onEmit: { Changed: ({ value }) => change(value, true) },
        }),
      ),
    h.p
      .class(
        value.mode === "full" || value.projects[project?.id] === "full"
          ? "permission-high"
          : "muted",
      )
      .children(
        descriptions[
          value.mode === "full"
            ? "full"
            : (value.projects[project?.id] ?? value.mode)
        ],
      ),
  );
}

export function approvalCards(h: H, m: Model, run: Run) {
  const jobs = m.data.approvals?.filter((item) => item.id === run.id);

  if (!jobs?.length) return false;

  return h.div
    .class("permission-cards")
    .attrs({ role: "region", "aria-label": "Pending approvals" })
    .children(
      jobs.map((job) => {
        const decide = (
          label: string,
          choice: PermissionChoice,
          remember = false,
        ) =>
          Button(h, {
            label,
            variant: choice === "allow" ? "primary" : "default",
            disabled: m.busy || !m.online,
            onClick: send(
              Action.cases.DecidePermission.make({
                id: run.id,
                key: job.key,
                choice,
                ...(remember ? { remember } : undefined),
                ...(job.form && choice === "allow"
                  ? { answer: m.dailyForm[job.key] ?? "{}" }
                  : undefined),
              }),
            ),
          });

        return h.div
          .key(job.key)
          .class("permission-card")
          .children(
            h.div
              .class("line")
              .attr("role", "status")
              .children(
                Icon(h, "ShieldCheck", 16),
                h.strong(job.title),
                h.small(providerName(job.provider) + " · " + job.worker),
              ),
            run.remote &&
              h.strong(
                "Runner · " + run.remote.name + " · " + run.remote.project,
              ),
            job.reason && h.p(job.reason),
            job.scope && h.small(job.scope),
            job.details && h.pre(job.details),
            job.form &&
              h.label(
                "JSON response · sent to this MCP server. Never include secrets.",
                h.textarea
                  .attrs({ "aria-label": "MCP response", rows: "4" })
                  .value(m.dailyForm[job.key] ?? "{}")
                  .on("input", (e) =>
                    Msg.DailyForm({
                      values: { ...m.dailyForm, [job.key]: e.value },
                    }),
                  ),
              ),
            !job.form &&
              !run.remote &&
              !!job.details &&
              h.details(
                h.summary("Remember an exact match"),
                h.p(
                  "Save this tool input and scope for this thread until removed or the mode changes.",
                ),
                Actions(h).children(
                  decide("Always allow this input", "allow", true),
                  decide("Always deny this input", "deny", true),
                ),
              ),
            Actions(h).children(
              decide("Deny", "deny"),
              job.session && decide("Allow for session", "session"),
              decide("Allow request", "allow"),
            ),
          );
      }),
    );
}
