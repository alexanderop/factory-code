import { modelOptions } from "../../../shared/models.ts";
import { Connected } from "../../../shared/connected.ts";
import { Action } from "../../../shared/contracts.ts";
import { Access, DailyChange, defaults } from "../../../shared/daily.ts";
import { target, SidebarChange } from "../../../shared/sidebar.ts";
import { Msg, send, selected, set, type Model } from "../../app/model.ts";
import { Button, inputStyle, Segmented } from "../../components/controls.ts";
import { Select } from "../../components/Select.ts";
import { openPull } from "../pulls/view.ts";
import type { H } from "../../app/ui.ts";

export function connectedPanel(h: H, m: Model) {
  const form = m.dailyForm,
    run = selected(m),
    daily = m.data.daily ?? defaults;

  const change = (key: string, value: string) =>
    Msg.DailyForm({ values: { ...form, [key]: value } });

  const field = (key: string, label: string) =>
    h.label.class("daily-field").children(
      label,
      h.input
        .class(inputStyle)
        .attrs({ "aria-label": label })
        .value(form[key] ?? "")
        .on("input", (e) => change(key, e.value)),
    );

  const button = (label: string, onClick: Msg, disabled = false) =>
    Button(h, { label, onClick, disabled: m.reportBusy || disabled });

  const query = (label: string, request: Connected) =>
    button(label, Msg.Connect({ request }), !m.online);

  const collection = daily.collections?.find((c) => c.name === form.workspace);

  const members = m.data.projects.flatMap((p) =>
    (form["member" + p.id] ??
      (collection?.projects.includes(p.id) ? "yes" : "")) === "yes"
      ? [p.id]
      : [],
  );

  const save = (projects: readonly string[]) =>
    send(
      Action.cases.Daily.make({
        revision: daily.revision,
        change: DailyChange.cases.Collection.make({
          name: form.workspace ?? "",
          projects,
        }),
      }),
    );

  const runs = m.data.runs.filter(
    (r) =>
      (!collection || collection.projects.includes(r.project)) &&
      !r.archived &&
      !r.sideChat &&
      !r.cloud &&
      r.provider !== "example",
  );

  const project = form.repo ?? m.project;
  const picked = runs.filter((r) => form[r.id] === "yes");

  const action = {
    _tag: "Sidebar" as const,
    targets: picked.map(target),
    change: SidebarChange.cases.Move.make({ name: form.group ?? "" }),
  };

  const tab = form.tab ?? "Workspaces";

  return h.div.class("connected-settings").children(
    Segmented(
      h,
      "Connected workspace sections",
      tab,
      ["Workspaces", "Outbox", "Access", "Services"],
      (value) => change("tab", value),
    ),
    tab === "Workspaces" &&
      h.div(
        h.h4("Repository workspaces"),
        h.div.class("line").children(
          button("All projects", Msg.DailyForm({ values: {} })),
          daily.collections?.map((c) =>
            Button(h, {
              label: c.name,
              selected: collection === c,
              onClick: Msg.DailyForm({ values: { workspace: c.name } }),
            }),
          ),
        ),
        field("workspace", "Workspace name"),
        h.div.class("line").children(
          m.data.projects.map((p) =>
            Button(h, {
              label: p.name,
              selected: members.includes(p.id),
              onClick: change(
                "member" + p.id,
                members.includes(p.id) ? "no" : "yes",
              ),
            }),
          ),
        ),
        h.div
          .class("line")
          .children(
            button(
              "Save workspace",
              save(members),
              !form.workspace?.trim() || !members.length || !m.online,
            ),
            collection && button("Forget workspace", save([]), !m.online),
          ),
        collection &&
          h.div
            .class("line")
            .children(
              m.data.projects.flatMap((p) =>
                collection.projects.includes(p.id)
                  ? [button("New in " + p.name, Msg.New({ id: p.id }))]
                  : [],
              ),
            ),
        h.h4("Group threads across repositories"),
        field("group", "Group name"),
        h.p(
          "Select threads from any project or machine. Leave the name empty to ungroup them.",
        ),
        h.div.class("line").children(
          button(
            "Apply group",
            send(action),
            !picked.length || !m.online || m.busy,
          ),
          button(
            "Queue group change",
            Msg.StageOffline({
              item: {
                action,
                title:
                  "Group " +
                  picked.length +
                  " threads · " +
                  (form.group || "Ungroup"),
                version: 0,
              },
            }),
            !picked.length,
          ),
        ),
        runs.map((r) =>
          h.div
            .key(r.id)
            .class("line")
            .children(
              Button(h, {
                label: form[r.id] === "yes" ? "Selected" : "Select",
                selected: form[r.id] === "yes",
                onClick: change(r.id, form[r.id] === "yes" ? "" : "yes"),
              }),
              button(r.title, Msg.Select({ id: r.id })),
              h.small(
                [
                  m.data.projects.find((p) => p.id === r.project)?.name,
                  r.remote?.name ?? "Local",
                  r.organization?.group,
                ]
                  .filter(Boolean)
                  .join(" · "),
              ),
            ),
        ),
      ),
    tab === "Outbox" &&
      h.div(
        h.h4("Offline queue"),
        h.p(
          "Saved on this device. Review before sending. A changed thread requires a new message.",
        ),
        run &&
          runs.includes(run) &&
          h.div(
            h.strong(run.title),
            field("message", "Follow-up message"),
            button(
              "Queue on this device",
              Msg.StageOffline({
                item: {
                  title: run.title,
                  version: run.updated,
                  action: Action.cases.Start.make({
                    project: run.project,
                    revision: "",
                    from: run.id,
                    workspaceVersion: run.workspaceVersion ?? "",
                    remoteVersion: run.remote?.version ?? 0,
                    provider: run.provider,
                    model: run.model,
                    ...modelOptions(run.effort, run.speed),
                    direct: run.provider !== "factory",
                    permission: run.permission ?? "standard",
                    prompt: form.message ?? "",
                  }),
                },
              }),
              !form.message?.trim(),
            ),
          ),
        m.outbox.map((item) =>
          h.div(
            h.strong(item.title),
            h.p(
              Action.guards.Start(item.action)
                ? item.action.prompt
                : item.action.targets
                    .map(
                      (t) =>
                        runs.find((r) => r.id === t.id)?.title ??
                        "Missing thread",
                    )
                    .join(", "),
            ),
            button(
              "Send now",
              Msg.FlushItem({ item, discard: false }),
              !m.online,
            ),
            button("Discard", Msg.FlushItem({ item, discard: true })),
          ),
        ),
      ),
    tab === "Access" &&
      h.div(
        h.h4("Environment access"),
        h.p(
          "Controls new requests from this workspace. Close existing terminals before restricting a runner.",
        ),
        m.data.environments.map((e) =>
          h.div(
            h.strong(e.name),
            h.div.class("line").children(
              Access.literals.map((mode) =>
                Button(h, {
                  label: mode,
                  selected: (daily.access?.[e.id] ?? "Full") === mode,
                  onClick: send(
                    Action.cases.Daily.make({
                      revision: daily.revision,
                      change: DailyChange.cases.Access.make({
                        environment: e.id,
                        mode,
                      }),
                    }),
                  ),
                }),
              ),
            ),
          ),
        ),
        h.h4("Devices and sharing"),
        h.p(
          "Pairing grants full workspace access. Guest links expose a read-only conversation snapshot.",
        ),
        query("Pair device", Connected.cases.Pair.make({})),
        run &&
          query(
            "Create guest link",
            Connected.cases.Share.make({ id: run.id }),
          ),
        m.pulls.item &&
          query(
            "Share #" + m.pulls.item.number + " description and patches",
            Connected.cases.ShareReview.make({
              repo: m.pulls.repo,
              item: m.pulls.item,
            }),
          ),
        query("Revoke all links and devices", Connected.cases.Revoke.make({})),
      ),
    tab === "Services" &&
      h.div(
        h.h4("Integrations"),
        Select(h, {
          key: "connected-repository",
          props: {
            label: "Repository",
            value: project,
            framed: true,
            options: m.data.projects.map((p) => ({
              value: p.id,
              label: p.name,
            })),
          },
          onEmit: { Changed: ({ value }) => change("repo", value) },
        }),
        field("lookup", "Issues and pull requests"),
        h.div.class("line").children(
          query(
            "Search Git host",
            Connected.cases.Search.make({
              project,
              query: form.lookup ?? "",
            }),
          ),
          query(
            "Discover all models",
            Connected.cases.Models.make({ project }),
          ),
          query("Live Codex limits", Connected.cases.Quota.make({})),
          query("Diagnostics", Connected.cases.Diagnostics.make({})),
        ),
        run?.remote &&
          h.div(
            field("port", "Runner preview port"),
            query(
              "Open tunnel",
              Connected.cases.Tunnel.make({
                id: run.id,
                port: Number(form.port) || 0,
              }),
            ),
            query(
              "Close tunnel",
              Connected.cases.CloseTunnel.make({ id: run.id }),
            ),
          ),
      ),
    m.reportBusy && h.p("Working…"),
    m.report.map((row) =>
      h.div(
        h.strong(row.title),
        h.p(row.detail),
        row.token &&
          (form.confirm === row.token
            ? h.div(
                h.p(
                  "Spend this credit to reset Codex limits? This cannot be undone.",
                ),
                query(
                  "Confirm spend one credit",
                  Connected.cases.Redeem.make({ token: row.token }),
                ),
                button("Cancel reset", change("confirm", "")),
              )
            : button("Review reset credit", change("confirm", row.token))),
        row.link &&
          h.a
            .attrs({
              href: row.link,
              target: "_blank",
              rel: "noreferrer",
              "data-external": "",
            })
            .children(row.link),
        row.link &&
          button(
            "Copy link",
            Msg.CopyText({ key: "connected-link", text: row.link }),
          ),
        !!row.pull &&
          row.repo &&
          button("Review #" + row.pull, openPull(row.repo, row.pull)),
      ),
    ),
    m.desktop &&
      h.div
        .class("line")
        .children(
          button("New desktop tab", Msg.DesktopWindow({ kind: "tab" })),
          button("Check for updates", Msg.DesktopWindow({ kind: "update" })),
        ),
    button("Back to settings", set("modal", "Settings")),
  );
}
