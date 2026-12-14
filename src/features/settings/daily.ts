import { Schema as S } from "effect";
import { Action, providerName, workspaces } from "../../../shared/contracts.ts";
import {
  defaults,
  workspaceDefaults,
  DailyChange,
  WorkspaceSettings,
} from "../../../shared/daily.ts";
import { Msg, send, set, type Model } from "../../app/model.ts";
import { Actions, Button, inputStyle } from "../../components/controls.ts";
import { Select } from "../../components/Select.ts";
import type { H } from "../../app/ui.ts";

const when = (ms: number) =>
  new Date(ms - new Date(ms).getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);

export function dailyPanel(h: H, m: Model) {
  const config = m.data.daily ?? defaults;
  const state = m.dailyForm;

  const projects = workspaces(m.data).filter(
    (p) =>
      !p.folder ||
      (m.modal === "Automations" &&
        m.data.runs.some(
          (r) => r.project === p.id && r.nativeSession && !r.archived,
        )),
  );

  const project =
    projects.find((p) => p.id === (state.project ?? m.project)) ?? projects[0];

  const change = (key: string, value: string) =>
    Msg.DailyForm({
      values:
        key === "project" && m.modal === "Worktrees"
          ? { project: value }
          : { ...state, [key]: value },
    });

  const val = (key: string, base: string | number | boolean = "") =>
    state[key] ?? String(base);

  const num = (key: string, base: number) =>
    Math.trunc(Number(val(key, base))) || 0;

  const bool = (key: string, base: boolean) => val(key, base) === "true";

  const field = (
    key: string,
    label: string,
    base: string | number = "",
    type = "text",
  ) =>
    h.label.class("daily-field").children(
      label,
      h.input
        .class(inputStyle)
        .attrs({ "aria-label": label, type })
        .value(val(key, base))
        .on("input", (e) => change(key, e.value)),
    );

  const toggle = (key: string, label: string, base: boolean) =>
    Button(h, {
      label,
      selected: bool(key, base),
      onClick: change(key, String(!bool(key, base))),
    });

  const pick = (
    key: string,
    label: string,
    value: string,
    values: readonly string[],
  ) =>
    h.label.class("daily-field").children(
      label,
      Select(h, {
        key,
        props: {
          framed: true,
          label,
          value,
          options: values.map((value) => ({
            value,
            label:
              key === "agent"
                ? providerName(value)
                : (projects.find((p) => p.id === value)?.name ?? value),
          })),
        },
        onEmit: { Changed: ({ value }) => change(key, value) },
      }),
    );

  const submit = (
    label: string,
    change: DailyChange,
    disabled = false,
    primary = false,
  ) =>
    Button(h, {
      label,
      disabled: disabled || !m.online || m.busy,
      variant: primary ? "primary" : "default",
      onClick: send(
        Action.cases.Daily.make({ revision: config.revision, change }),
      ),
    });

  const select =
    project &&
    pick(
      "project",
      "Git project",
      project.id,
      projects.map((p) => p.id),
    );

  if (m.modal === "Maintenance")
    return h.div(
      h.p(
        "Zero disables cleanup or compaction. Cleanup removes archived scratch conversations and keeps their files. Idle compaction may incur model charges.",
      ),
      field(
        "scratch",
        "Delete archived scratch history after days",
        config.scratchDays,
        "number",
      ),
      field(
        "minutes",
        "Compact idle chats after minutes",
        config.compactMinutes,
        "number",
      ),
      field(
        "idle",
        "Show idle terminals after minutes",
        config.idleMinutes,
        "number",
      ),
      Actions(h).children(
        toggle("context", "Always show context usage", config.context),
        toggle("native", "Prefer native compaction", config.nativeCompact),
      ),
      submit(
        "Save maintenance",
        DailyChange.cases.Preferences.make({
          scratchDays: num("scratch", config.scratchDays),
          compactMinutes: num("minutes", config.compactMinutes),
          idleMinutes: num("idle", config.idleMinutes),
          context: bool("context", config.context),
          nativeCompact: bool("native", config.nativeCompact),
        }),
        false,
        true,
      ),
      h.h4("Archived worktrees"),
      h.p(
        "Only clean, unshared worktrees can be removed. Conversation history and Git branches stay available.",
      ),
      m.data.runs.map(
        (r) =>
          r.archived &&
          !r.inPlace &&
          !r.remote &&
          !r.missing &&
          !r.folder &&
          !r.cloud &&
          !r.origin &&
          h.details.children(
            h.summary(r.title),
            h.code(r.cwd),
            submit(
              "Remove this worktree",
              DailyChange.cases.Clean.make({ id: r.id, version: r.updated }),
            ),
          ),
      ),
    );

  if (m.modal === "Worktrees") {
    if (!project) return h.p("Add a Git project to configure new worktrees.");
    const opt = config.projects[project.id] ?? workspaceDefaults;

    const options = {
      branch: val("branch", opt.branch).trim(),
      sparse: val("sparse", opt.sparse).trim(),
      layout: S.decodeUnknownSync(WorkspaceSettings.fields.layout)(
        val("layout", opt.layout),
      ),
      submodules: S.decodeUnknownSync(WorkspaceSettings.fields.submodules)(
        val("submodules", opt.submodules),
      ),
      previewWait: num("wait", opt.previewWait),
      setupMoves: bool("moves", opt.setupMoves),
    };

    return h.div(
      select,
      h.p(
        "Applies to new local worktrees. Leave the starting branch empty for HEAD. Sparse checkout keeps root files and the selected folders.",
      ),
      field("branch", "Starting local branch", opt.branch),
      field("sparse", "Sparse folders, comma separated", opt.sparse),
      pick("layout", "Group worktree folders by", options.layout, [
        "flat",
        "project",
        "date",
      ]),
      pick("submodules", "Initialize submodules", options.submodules, [
        "off",
        "top",
        "recursive",
      ]),
      field("wait", "Wait for preview in seconds", opt.previewWait, "number"),
      toggle("moves", "Run setup after a workspace move", opt.setupMoves),
      h.p(
        "Setup on move runs this project’s saved commands in its original folder. Submodules may contact external Git hosts.",
      ),
      Actions(h).children(
        submit(
          "Save worktree options",
          DailyChange.cases.Workspace.make({ project: project.id, options }),
          false,
          true,
        ),
        Button(h, {
          label: "Cleanup and idle settings",
          onClick: set("modal", "Maintenance"),
        }),
      ),
    );
  }

  const agents = DailyChange.cases.Schedule.fields.provider.literals.filter(
    (a) => (a === "factory" ? project?.factory : m.data.providers.includes(a)),
  );

  const provider = S.decodeUnknownSync(
    DailyChange.cases.Schedule.fields.provider,
  )(val("agent", agents[0] ?? "codex"));

  const next = Date.parse(val("at")) || 0;

  return h.div(
    config.jobs.map((job) => {
      const action = (
        op: "pause" | "resume" | "remove" | "run",
        label: string,
      ) => submit(label, DailyChange.cases.Job.make({ id: job.id, op }));

      return h.section
        .key(job.id)
        .class("side-card")
        .children(
          h.strong(job.name),
          h.p(
            (projects.find((p) => p.id === job.project)?.name ??
              "Missing project") +
              " · " +
              providerName(job.provider) +
              " · " +
              (job.enabled ? new Date(job.next).toLocaleString() : "Paused") +
              (job.minutes ? " · Every " + job.minutes + " min" : " · Once"),
          ),
          h.p(job.prompt.slice(0, 320)),
          h.details.children(h.summary("Automation ID"), h.code(job.id)),
          Actions(h).children(
            action("run", "Run now"),
            job.enabled ? action("pause", "Pause") : action("resume", "Resume"),
            Button(h, {
              label: "Edit",
              onClick: Msg.DailyForm({
                values: {
                  id: job.id,
                  name: job.name,
                  agent: job.provider,
                  thread: job.thread ?? "",
                  model: job.model,
                  project: job.project,
                  task: job.prompt,
                  repeat: String(job.minutes),
                  at: when(job.next),
                },
              }),
            }),
            action("remove", "Remove"),
          ),
          job.history.map((row) => {
            const run = m.data.runs.find((r) => r.id === row.run);

            return h.div(
              h.small(new Date(row.at).toLocaleString()),
              run
                ? Button(h, {
                    label: "Open run · " + run.status,
                    onClick: Msg.Select({ id: run.id }),
                  })
                : h.p(row.error || "Run removed"),
            );
          }),
        );
    }),
    h.h4(state.id ? "Edit automation" : "New automation"),
    select,
    project && agents.length
      ? h.div(
          field("name", "Automation name"),
          pick("agent", "Run with", provider, agents),
          h.label.class("daily-field").children(
            "Session",
            Select(h, {
              key: "session",
              props: {
                framed: true,
                label: "Automation session",
                value: val("thread"),
                options: [
                  { label: "Fresh worktree", value: "" },
                  ...m.data.runs.flatMap((r) =>
                    r.nativeSession &&
                    r.project === project.id &&
                    r.provider === provider &&
                    !r.archived
                      ? [{ label: "Continue · " + r.title, value: r.id }]
                      : [],
                  ),
                ],
              },
              onEmit: { Changed: ({ value }) => change("thread", value) },
            }),
          ),
          provider !== "factory" &&
            !val("thread") &&
            field("model", "Model override"),
          h.textarea
            .class(inputStyle)
            .attrs({
              "aria-label": "Scheduled task",
              rows: "4",
              placeholder: "What should the agent do?",
            })
            .value(val("task"))
            .on("input", (e) => change("task", e.value)),
          field("at", "First run in local time", "", "datetime-local"),
          field("repeat", "Repeat every N minutes, 0 for once", 0, "number"),
          h.p(
            "Runs while the local server is open. Missed intervals run once on restart. Runs use standard permissions and the active account. Continue reuses the thread and its working directory. Provider recovery may start a fresh session. Model charges and configured project actions may apply.",
          ),
          submit(
            state.id ? "Save automation" : "Schedule automation",
            DailyChange.cases.Schedule.make({
              id: val("id"),
              project: project.id,
              thread: val("thread"),
              name: val("name"),
              prompt: val("task"),
              model: provider === "factory" ? "" : val("model"),
              provider,
              minutes: num("repeat", 0),
              next,
            }),
            !next ||
              !state.name ||
              !state.task ||
              !agents.includes(provider) ||
              (!!project.folder && !val("thread")),
            true,
          ),
        )
      : h.p("Add a Git project and install an agent CLI first."),
  );
}
