import { Schema as S } from "effect";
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
import type { H } from "../../app/ui.ts";
import { Button, Icon, Actions, Property } from "../../components/controls.ts";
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

export function permissionButton(h: H, m: Model, wide = false) {
  if (!canChooseMode(m)) return false;
  const current = threadMode(m);
  const compact = current === "standard" && !wide;

  return Button(h, {
    accessibleLabel: "Permissions",
    label: compact ? "Permissions" : permissionNames[current],
    icon: "ShieldCheck",
    variant: compact ? "icon" : "plain",
    className: current === "full" ? "permission-high" : "permission-pick",
    onClick: set("modal", "Permissions"),
    disabled: m.busy,
  });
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

  const locked =
    run &&
    (run.status === "running" ||
      run.status === "waiting" ||
      !!run.queue?.items.length);

  return h.div.class("permission-list").children(
    target && h.strong("Runner · " + target),
    h.p(
      run
        ? "Applies to future turns of this thread, including automatic follow-ups."
        : "Applies to this new thread and its follow-ups.",
    ),
    locked &&
      h.p
        .class("permission-high")
        .children(
          "Finish the current run and clear queued requests before changing permissions.",
        ),
    PermissionMode.literals
      .filter((mode) => !modes || modes.includes(mode) || mode === current)
      .map((mode) =>
        h.button
          .key(mode)
          .class(
            "permission-row",
            mode === current && "chosen",
            mode === "full" && "permission-high",
          )
          .attrs({
            "aria-label": permissionNames[mode],
            "aria-pressed": String(mode === current),
          })
          .disabled(!!locked || m.busy || !m.online || mode === current)
          .on(
            "click",
            run
              ? send(
                  Action.cases.SetPermission.make({
                    id: run.id,
                    mode,
                    expected: current,
                  }),
                )
              : Msg.DraftPermission({ mode }),
          )
          .children(
            Icon(h, mode === current ? "CircleCheck" : "ShieldCheck", 17),
            h.span(
              h.strong(permissionNames[mode]),
              h.small(descriptions[mode]),
            ),
          ),
      ),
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

  const options = PermissionMode.literals.map((mode) => ({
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
        const decide = (label: string, choice: PermissionChoice) =>
          Button(h, {
            label,
            variant: choice === "allow" ? "primary" : "default",
            disabled: m.busy || !m.online,
            onClick: send(
              Action.cases.DecidePermission.make({
                id: run.id,
                key: job.key,
                choice,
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
            Actions(h).children(
              decide("Deny", "deny"),
              job.session && decide("Allow for session", "session"),
              decide("Allow request", "allow"),
            ),
          );
      }),
    );
}
