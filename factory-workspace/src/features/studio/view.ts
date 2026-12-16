import { hostControls, Panel } from "../../adapters/hostControls.ts";
import { Patch } from "../../components/Patch.ts";
import { Select } from "../../components/Select.ts";
import {
  Button,
  Icon,
  Switch,
  type IconName,
} from "../../components/controls.ts";
import { routePreview } from "./routes.ts";
import { canvas } from "./canvas.ts";
import {
  updateRoutes,
  nodePath,
  routes,
  spliceStage,
  removeStage,
} from "./routing.ts";
import { isSeq, isMap, isScalar, parseDocument } from "yaml";
import { Msg, set, send, type Model } from "../../app/model.ts";
import {
  Action,
  label,
  permitted,
  providerName,
  type Project,
  type Factory,
} from "../../../shared/contracts.ts";
import { yamlEditor } from "./yaml/mount.ts";
import { focus, type H } from "../../app/ui.ts";

function review(h: H, base: string, next: string) {
  const a = base.split("\n"),
    b = next.split("\n");

  let first = 0,
    end = 0;

  while (first < a.length && a[first] === b[first]) first++;

  while (
    end < Math.min(a.length, b.length) - first &&
    a.at(-1 - end) === b.at(-1 - end)
  )
    end++;
  const removed = a.slice(first, a.length - end);
  const added = b.slice(first, b.length - end);

  return Patch(h, {
    key: "factory-review",
    props: {
      file: "factory.yaml",
      added: added.length,
      removed: removed.length,
      lines: [
        ...a.slice(Math.max(0, first - 3), first).map((l) => "  " + l),
        ...removed.map((l) => "- " + l),
        ...added.map((l) => "+ " + l),
        ...b.slice(b.length - end, b.length - end + 3).map((l) => "  " + l),
      ],
    },
  });
}

function editor(
  h: H,
  m: Model,
  f: Factory,
  source: string,
  doc: ReturnType<typeof parseDocument>,
) {
  const stages = doc.getIn(["blueprint", "stages"], true);

  if (doc.errors.length || !isMap(stages) || !stages.items.length)
    return h.div.class("studio-warning").children(
      h.p(
        doc.errors[0]?.message ?? "No editable stages. Check blueprint.stages.",
      ),
      Button(h, {
        label: "Edit YAML",
        onClick: set("studioTab", "YAML"),
        icon: "FileCode2",
      }),
    );
  const ids = stages.items.map(({ key }) => String(key));

  const id =
    m.editStage === "start" || ids.includes(m.editStage) ? m.editStage : ids[0];

  const start = id === "start",
    path = nodePath(id);

  const val = (at: (string | number)[]) => String(doc.getIn(at) ?? "");
  const title = (k: string) => val([...nodePath(k), "displayName"]) || label(k);
  const file = val([...path, "prompt", "file"]);
  const gates = doc.getIn([...path, "gates"], true);

  const gate =
    isMap(gates) && gates.items.length ? String(gates.items[0].key) : "";

  function modify(
    at: (string | number)[],
    value:
      string | { approval: { prompt: string; outputs: string } } | undefined,
  ) {
    try {
      const out = doc.clone();

      if (value === undefined) out.deleteIn(at);
      else out.setIn(at, out.createNode(value));

      return Msg.ChangeSource({ source: out.toString({ lineWidth: 0 }) });
    } catch {
      return Msg.Error({ message: "Edit this field directly in YAML." });
    }
  }

  function change(at: (string | number)[], value: string) {
    const node = doc.getIn(at, true);

    if (node === undefined) return modify(at, value);

    if (!isScalar(node) || !node.range || node.anchor || node.tag)
      return Msg.Error({ message: "Edit this field directly in YAML." });
    const [a, b] = node.range;

    return Msg.ChangeSource({
      source:
        source.slice(0, a) +
        JSON.stringify(value) +
        (source.slice(a, b).endsWith("\n") ? "\n" : "") +
        source.slice(b),
    });
  }

  function field(name: string, at: (string | number)[], placeholder = "") {
    return h.label.class("field").children(
      name,
      h.input
        .attrs({ "aria-label": name, placeholder })
        .value(val(at))
        .disabled(m.busy)
        .on("input", (e) => change(at, e.value)),
    );
  }

  function select(
    name: string,
    at: (string | number)[],
    options: string[],
    display: (v: string) => string,
  ) {
    return h.label.class("field").children(
      name,
      Select(h, {
        key: JSON.stringify(at),
        props: {
          label: name,
          value: val(at),
          disabled: m.busy,
          options: options.map((value) => ({ value, label: display(value) })),
        },
        onEmit: { Changed: ({ value }) => change(at, value) },
      }),
    );
  }

  const route = routes(doc, id);
  const at = [...path, "to"];
  const ordered = isSeq(doc.getIn(at, true));
  const points = ["start", ...ids].flatMap((k) => routes(doc, k));
  const insertion = points.find((e) => e.from + ":" + e.index === m.insertFrom);

  const text = (k: string) =>
    k === "end" || k === "start" ? label(k) : title(k);

  function insert() {
    if (!insertion) return Msg.Error({ message: "Select a connection." });

    try {
      const assigned =
        val([...nodePath(insertion.from), "worker"]) ||
        f.workers.find((w) => w.role !== "foreman")?.id ||
        f.workers[0].id;

      return Msg.ChangeSource(
        spliceStage(doc, ids, insertion, m.insertName, assigned),
      );
    } catch (e) {
      return Msg.Error({ message: String(e) });
    }
  }

  function remove() {
    try {
      return Msg.ChangeSource(removeStage(doc, ids, id));
    } catch (e) {
      return Msg.Error({ message: String(e) });
    }
  }

  function routeAction(
    name: string,
    action: Parameters<typeof updateRoutes>[2],
    index: number,
    glyph: IconName,
    disabled = false,
  ) {
    return h.button
      .class(action === "add" || action === "always" ? "plain" : "icon-only")
      .attrs({ "aria-label": name, title: name })
      .disabled(m.busy || disabled)
      .on("click", () => {
        try {
          return Msg.ChangeSource({
            source: updateRoutes(
              doc,
              id,
              action,
              index,
              start ? ids[0] : "end",
            ),
          });
        } catch {
          return Msg.Error({ message: "Edit these routes in YAML." });
        }
      })
      .children(
        Icon(h, glyph, 14),
        (action === "add" || action === "always") && name,
      );
  }

  const routeLabel = (key: string) =>
    key === "end" ? "End" : title(key) + " · " + key;

  const harness = ["workerDefaults", "harness"];

  return h.div.class("studio-grid").children(
    canvas(h, m, doc, ids, id, title),
    h.div
      .class("studio-body scroll")
      .key(insertion ? "insert" : id)
      .children(
        insertion
          ? h.div.class("form-block").children(
              h.div.class("apart").children(
                h.h2("Insert stage"),
                Button(h, {
                  label: "Cancel insertion",
                  onClick: Msg.Insert({ from: "" }),
                  icon: "X",
                  variant: "icon",
                }),
              ),
              h.p
                .class("line")
                .children(
                  text(insertion.from),
                  Icon(h, "ChevronRight", 14),
                  text(insertion.to),
                ),
              insertion.when && h.p.class("muted").children(insertion.when),
              h.label.class("field").children(
                "Stage name",
                h.input
                  .attrs({
                    "aria-label": "Stage name",
                    placeholder: "Regression tests",
                  })
                  .onMount(focus({}))
                  .value(m.insertName)
                  .on("input", (e) => set("insertName", e.value))
                  .on("keydown", (e) =>
                    e.key === "Enter" ? insert() : undefined,
                  ),
              ),
              Button(h, {
                label: "Insert stage",
                onClick: insert(),
                icon: "Plus",
                variant: "primary",
                disabled: !m.insertName.trim() || m.busy,
              }),
            )
          : h.div
              .class("form-block")
              .key(id)
              .children(
                h.div
                  .class("apart inspector-title")
                  .children(
                    h.h2(start ? "Start" : title(id)),
                    h.code(start ? "blueprint.start" : "stages." + id),
                  ),
                start
                  ? h.div(
                      field("Factory name", ["name"]),
                      select(
                        "Default harness",
                        [...harness, "type"],
                        ["codex", "claude-code"],
                        providerName,
                      ),
                      field(
                        "Default model",
                        [...harness, "model"],
                        "CLI default",
                      ),
                      h.p
                        .class("muted")
                        .children(
                          "Workers can override these defaults in their worker.md files.",
                        ),
                    )
                  : h.div(
                      field("Stage label", [...path, "displayName"], label(id)),
                      select(
                        "Assigned worker",
                        [...path, "worker"],
                        f.workers.map((w) => w.id),
                        (k) =>
                          k + " · " + f.workers.find((w) => w.id === k)?.role,
                      ),
                      h.label.class("field").children(
                        "Stage prompt",
                        file
                          ? h.div
                              .class("file-prompt")
                              .children(
                                h.code(file),
                                h.p(
                                  f.steps.find((s) => s.id === id)?.prompt ??
                                    "",
                                ),
                                h.small(
                                  "Edit the linked Markdown in the factory folder.",
                                ),
                              )
                          : h.textarea
                              .attrs({
                                rows: "4",
                                "aria-label": "Stage prompt",
                              })
                              .value(val([...path, "prompt"]))
                              .disabled(m.busy)
                              .on("input", (e) =>
                                change([...path, "prompt"], e.value),
                              ),
                      ),
                      h.div.class("gate-control apart").children(
                        h.span
                          .class("line")
                          .children(
                            Icon(h, "ShieldCheck"),
                            "Require human approval",
                          ),
                        Switch(h, {
                          label: "Require human approval",
                          checked: !!gate,
                          disabled:
                            m.busy || (isMap(gates) && gates.items.length > 1),
                          onToggle: () =>
                            modify(
                              [...path, "gates"],
                              gate
                                ? undefined
                                : {
                                    approval: {
                                      prompt:
                                        "Continue after " + title(id) + "?",
                                      outputs:
                                        "Approve to continue or reject to stop.",
                                    },
                                  },
                            ),
                        }),
                      ),
                      gate &&
                        field("Approval question", [
                          ...path,
                          "gates",
                          gate,
                          "prompt",
                        ]),
                    ),
                h.div.class("rule-heading apart").children(
                  h.strong
                    .class("line")
                    .children(
                      Icon(h, "GitBranch", 15),
                      ordered ? "Ordered routes" : "Routing",
                    ),
                  Button(h, {
                    label: "Preview routes",
                    onClick: Msg.Trace({ trail: [] }),
                    icon: "Play",
                    variant: "plain",
                  }),
                ),
                ordered &&
                  h.p
                    .class("ordered-hint")
                    .children(
                      "The first match wins. Put specific conditions first.",
                    ),
                route.map((edge, i) =>
                  h.div
                    .class(ordered ? "route-edit" : "single-route")
                    .children(
                      ordered &&
                        h.div
                          .class("rule-bar")
                          .children(
                            h.span.class("route-index").children(String(i + 1)),
                            h.strong(i === 0 ? "If" : "Else if"),
                            h.div
                              .class("right")
                              .children(
                                routeAction(
                                  "Move route " + (i + 1) + " up",
                                  "up",
                                  i,
                                  "ArrowUp",
                                  i === 0,
                                ),
                                routeAction(
                                  "Move route " + (i + 1) + " down",
                                  "down",
                                  i,
                                  "ArrowDown",
                                  i === route.length - 1,
                                ),
                                routeAction(
                                  "Remove route " + (i + 1),
                                  "remove",
                                  i,
                                  "Trash2",
                                  route.length === 1,
                                ),
                              ),
                          ),
                      ordered &&
                        field(
                          "Condition " + (i + 1),
                          [...at, i, "when"],
                          "When should this route be taken?",
                        ),
                      select(
                        ordered ? "Destination " + (i + 1) : "Next stage",
                        edge.path,
                        start ? ids : [...ids, "end"],
                        routeLabel,
                      ),
                      ordered &&
                        route.length === 1 &&
                        routeAction(
                          "Make unconditional",
                          "always",
                          i,
                          "ArrowRight",
                        ),
                      ordered &&
                        edge.when.trim().toLowerCase() === "otherwise" &&
                        i < route.length - 1 &&
                        h.p
                          .class("ordered-hint")
                          .children(
                            "Move Otherwise to the end so later conditions can match.",
                          ),
                    ),
                ),
                h.div.class("inspector-tools").children(
                  Button(h, {
                    label: "Add stage",
                    onClick: Msg.Insert({ from: id + ":0" }),
                    icon: "Plus",
                    disabled: m.busy || !route.length,
                  }),
                  routeAction("Add condition", "add", 0, "GitBranch"),
                ),
                !start &&
                  h.div.class("io-fields").children(
                    field(
                      "Inputs",
                      [...path, "inputs"],
                      "What this stage needs",
                    ),
                    field(
                      "Outputs",
                      [...path, "outputs"],
                      "What the next worker receives",
                    ),
                    Button(h, {
                      label: "Remove stage",
                      onClick: remove(),
                      icon: "Trash2",
                      variant: "plain",
                      className: "danger",
                      disabled:
                        ids.length < 2 ||
                        m.busy ||
                        ordered ||
                        route.length !== 1,
                    }),
                  ),
              ),
      ),
  );
}

export function studio(
  h: H,
  m: Model,
  p: Pick<Project, "id" | "factory" | "name" | "revision">,
) {
  const f = p.factory!;
  const creating = p.revision === "new" || p.revision === "new-pstack";
  const changed = m.edits.find((d) => d.id === p.id);

  const draft =
    changed ??
    (creating
      ? {
          revision: "new",
          original: "",
          source: f.source.replace(
            "name: Shared workflow",
            "name: " + (p.id === "global" ? "Shared" : "Project") + " workflow",
          ),
        }
      : undefined);

  const source = draft?.source ?? f.source;
  const global = p.id === "global";
  const doc = parseDocument(source, { uniqueKeys: true });
  const name = String(doc.get("name") ?? f.name);
  const reviewMode = m.studioTab === "Review" && !!draft;

  const act = send(
    Action.cases.FactoryEdit.make({
      id: p.id,
      source,
      revision: draft?.revision ?? p.revision,
      save: reviewMode,
    }),
  );

  return h.div
    .key("studio-" + p.id)
    .class("studio")
    .children(
      h.div.class("studio-nav").children(
        h.button
          .class("plain factory-settings")
          .attrs({
            "aria-label": "Factory settings",
            title: "Factory name, harness and start routes",
          })
          .on("click", set("editStage", "start"))
          .children(
            Icon(h, "Settings2"),
            h.strong.class("truncate").children(name),
          ),
        m.embedded
          ? !m.modal &&
              h.span.attr("hidden", "").onMount(
                hostControls({
                  panel: Panel.cases.Studio.make({
                    tab: m.studioTab,
                    name: p.name,
                    global,
                  }),
                  disabled: m.busy,
                }),
              )
          : ["Stages", "Routes", "YAML"].map((t) =>
              Button(h, {
                label: t,
                onClick: set("studioTab", t),
                selected: t === m.studioTab,
                variant: "plain",
              }),
            ),
        h.div.class("right").children(
          m.embedded &&
            Button(h, {
              label: "Activity",
              icon: "MessageSquare",
              variant: "plain",
              onClick: set("section", "Activity"),
            }),
          !global &&
            !creating &&
            Button(h, {
              label: "Evaluations",
              icon: "FlaskConical",
              variant: "icon",
              onClick: set("modal", "Evaluations"),
            }),
          Button(h, {
            label: "Design with agent",
            onClick: Msg.Design({ scope: global ? "global" : "project" }),
            icon: "MessageSquare",
            variant: "plain",
            className: "agent-design",
            disabled: m.busy,
          }),
          changed &&
            Button(h, {
              label: "Reset",
              onClick: Msg.ResetSource(),
              variant: "plain",
              disabled: m.busy,
            }),
          Button(h, {
            label: reviewMode ? "Save factory" : "Review changes",
            onClick: act,
            icon: reviewMode ? "Check" : "FileDiff",
            variant: "primary",
            disabled: !draft || m.busy || !m.online,
          }),
        ),
      ),
      h.div.class("source-path").children(
        h.div.class("scope-tabs").children(
          h.button
            .class("scope-label", !global && "active")
            .attrs({
              "aria-pressed": String(!global),
              "aria-label": "Project factory",
            })
            .disabled(m.busy)
            .on("click", Msg.EditLocal())
            .children("Project"),
          h.button
            .class("scope-label", "global", global && "active")
            .attrs({
              "aria-pressed": String(global),
              "aria-label": "Global factory",
            })
            .disabled(m.busy)
            .on("click", Msg.EditGlobal())
            .children("Global"),
        ),
        Icon(h, "FileCode2", 14),
        h.code(f.path),
        Button(h, {
          label: "Environments",
          onClick: set("modal", "Environments"),
          icon: "Server",
          variant: "plain",
        }),
        m.studioTab === "YAML" && doc.errors.length > 0
          ? h.span
              .class("yaml-problem truncate")
              .attrs({ title: doc.errors[0].message, role: "status" })
              .children(doc.errors[0].message.split("\n")[0])
          : h.span(
              creating ? "New factory" : draft ? "Unsaved draft" : "Saved",
            ),
      ),
      global &&
        m.data.defaults.mode === "off" &&
        h.div
          .class("scope-note")
          .children(
            "Global factory is off. Choose where to apply it in Global defaults.",
          ),
      !global &&
        m.data.defaults.mode === "all" &&
        h.div
          .class("scope-note")
          .children(
            "All projects currently use the global factory. Saving here only changes this project's files.",
          ),
      !global &&
        permitted(f, "github") &&
        m.data.projects.find((project) => project.id === p.id)?.actionsRepo
        ? h.div.class("scope-note cloud-option").children(
            h.span(
              (f.sketchcastRunner
                ? "Local project runner available. "
                : f.warning
                  ? "Local factory unavailable. "
                  : "") + "GitHub Actions uses the published default branch.",
            ),
            Button(h, {
              label: "Run on GitHub Actions",
              onClick: Msg.New({ id: p.id, github: true }),
              icon: "Cloud",
              variant: "plain",
              disabled: m.busy,
            }),
          )
        : !f.sketchcastRunner &&
            f.warning &&
            h.div
              .class("scope-note")
              .attr("title", f.warning)
              .children(
                "Local factory unavailable. " +
                  (f.warning.split(". ")[0] + "."),
              ),
      m.studioTab === "Saved" &&
        h.div
          .class("saved line")
          .children(
            Icon(h, "CircleCheck"),
            "Factory saved. Existing runs keep their original blueprint.",
          ),
      m.studioTab === "YAML"
        ? h.div
            .key("yaml-" + p.id)
            .class("yaml-editor")
            .onMount(
              yamlEditor({
                source,
                busy: m.busy,
                workers: f.workers.map(({ id, role }) => ({ id, role })),
              }),
            )
        : m.studioTab === "Routes"
          ? routePreview(h, m, doc)
          : reviewMode
            ? h.div
                .class("studio-review scroll")
                .children(
                  h.div
                    .class("line green")
                    .children(
                      Icon(h, "CircleCheck"),
                      "Blueprint checks passed",
                    ),
                  h.p(
                    p.id === "global"
                      ? "Saving changes the shared factory for all projects using it. Existing threads keep their original workflow."
                      : "Saving updates " +
                          f.path +
                          " in " +
                          p.name +
                          " for new runs. Your current thread keeps its snapshot.",
                  ),
                  p.revision === "new-pstack" &&
                    h.p(
                      "Saving also copies the PStack stage prompts, worker skills and license. The built-in factory stays unchanged.",
                    ),
                  creating &&
                    h.p(
                      "Also creates " +
                        f.workers
                          .map((w) => "workers/" + w.id + "/worker.md")
                          .join(", ") +
                        " in the factory folder.",
                    ),
                  review(h, draft.original, source),
                )
            : editor(h, m, f, source, doc),
    );
}
