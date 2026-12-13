import { isMap, isScalar, parseDocument } from "yaml";
import { Msg, set, send, type Model } from "./model.ts";
import { label, type Project, type Factory } from "./contracts.ts";
import { ui, stageIcon, type H } from "./ui.ts";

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
  return h.div.class("patch").children(
    h.pre(
      a.slice(Math.max(0, first - 3), first).map((l) => h.div("  " + l)),
      a
        .slice(first, a.length - end)
        .map((l) => h.div.class("minus").children("- " + l)),
      b
        .slice(first, b.length - end)
        .map((l) => h.div.class("plus").children("+ " + l)),
      b.slice(b.length - end, b.length - end + 3).map((l) => h.div("  " + l)),
    ),
  );
}

function editor(h: H, m: Model, f: Factory, source: string) {
  const { icon, button } = ui(h);
  const doc = parseDocument(source, { uniqueKeys: true });
  const stages = doc.getIn(["blueprint", "stages"], true);
  if (doc.errors.length || !isMap(stages) || !stages.items.length)
    return h.div
      .class("studio-warning")
      .children(
        h.p(
          doc.errors[0]?.message ??
            "No editable stages. Check blueprint.stages.",
        ),
        button("Edit YAML", set("studioTab", "YAML"), "FileCode2"),
      );
  const ids = stages.items.map(({ key }) => String(key));
  const id = ids.includes(m.editStage) ? m.editStage : ids[0];
  const path = ["blueprint", "stages", id];
  const get = (...keys: string[]) =>
    String(doc.getIn([...path, ...keys]) ?? "");
  const title = (key: string) =>
    String(
      doc.getIn(["blueprint", "stages", key, "displayName"]) || label(key),
    );
  const file = get("prompt", "file");
  const gates = doc.getIn([...path, "gates"], true);
  const gate =
    isMap(gates) && gates.items.length ? String(gates.items[0].key) : "";
  function change(keys: string[], value: string) {
    const node = doc.getIn([...path, ...keys], true);
    if (!isScalar(node) || !node.range || node.anchor || node.tag)
      return Msg.Error({ message: "Edit this field directly in YAML." });
    const [start, end] = node.range;
    const newline = source.slice(start, end).endsWith("\n") ? "\n" : "";
    return Msg.ChangeSource({
      source:
        source.slice(0, start) +
        JSON.stringify(value) +
        newline +
        source.slice(end),
    });
  }
  function toggle() {
    const output = doc.clone();
    const key = [...path, "gates"];
    if (gate) output.deleteIn(key);
    else
      output.setIn(
        key,
        output.createNode({
          approval: {
            prompt: "Continue after " + title(id) + "?",
            outputs: "Approve to continue or reject to stop.",
          },
        }),
      );
    return Msg.ChangeSource({ source: output.toString({ lineWidth: 0 }) });
  }
  const next = doc.getIn([...path, "to"], true);
  return h.div.class("studio-grid").children(
    h.div.class("stage-rail scroll").children(
      h.div.class("caption").children("Stages", h.small(String(ids.length))),
      ids.map((key) =>
        h.button
          .key(key)
          .class("stage-item", key === id && "selected")
          .attr("aria-pressed", key === id ? "true" : "false")
          .on("click", set("editStage", key))
          .children(
            icon(stageIcon(key), 16),
            h.span.class("truncate").children(title(key)),
            doc.hasIn(["blueprint", "stages", key, "gates"]) &&
              icon("ShieldCheck", 14),
          ),
      ),
    ),
    h.div.class("studio-body scroll").children(
      h.div.class("form-block").children(
        h.div.class("apart").children(h.h2(title(id)), h.code("stages." + id)),
        h.label.class("field").children(
          "Assigned worker",
          h.select
            .attr("aria-label", "Assigned worker")
            .value(get("worker"))
            .disabled(m.busy)
            .on("change", (e) => change(["worker"], e.value))
            .children(
              f.workers.map((w) =>
                h.option
                  .attr("value", w.id)
                  .selected(w.id === get("worker"))
                  .children(w.id + " · " + w.role),
              ),
            ),
        ),
        h.label.class("field").children(
          "Stage prompt",
          file
            ? h.div
                .class("file-prompt")
                .children(
                  h.code(file),
                  h.p(f.steps.find((s) => s.id === id)?.prompt ?? ""),
                  h.small("Edit this Markdown file in the factory folder."),
                )
            : h.textarea
                .attrs({ rows: "5", "aria-label": "Stage prompt" })
                .value(get("prompt"))
                .disabled(m.busy)
                .on("input", (e) => change(["prompt"], e.value)),
        ),
        h.div.class("gate-control apart").children(
          h.span
            .class("line")
            .children(icon("ShieldCheck"), "Require human approval"),
          h.button
            .class("switch", !!gate && "on")
            .attrs({
              role: "switch",
              "aria-label": "Require human approval",
              "aria-checked": gate ? "true" : "false",
            })
            .disabled(m.busy || (isMap(gates) && gates.items.length > 1))
            .on("click", () => toggle())
            .children(h.i.class("knob")),
        ),
        gate &&
          h.label.class("field").children(
            "Approval question",
            h.input
              .attr("aria-label", "Approval question")
              .value(get("gates", gate, "prompt"))
              .disabled(m.busy)
              .on("input", (e) => change(["gates", gate, "prompt"], e.value)),
          ),
        isScalar(next)
          ? h.label.class("field").children(
              "Next stage",
              h.select
                .attr("aria-label", "Next stage")
                .value(get("to"))
                .disabled(m.busy)
                .on("change", (e) => change(["to"], e.value))
                .children(
                  [...ids, "end"].map((key) =>
                    h.option
                      .attr("value", key)
                      .selected(key === get("to"))
                      .children(key === "end" ? "End" : title(key)),
                  ),
                ),
            )
          : button(
              "Edit conditional routes in YAML",
              set("studioTab", "YAML"),
              "GitBranch",
              "plain",
            ),
        h.div
          .class("studio-foot")
          .children(
            "Open Factory Spec 0.1 · ",
            button(
              "Edit all fields",
              set("studioTab", "YAML"),
              "FileCode2",
              "plain",
            ),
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
  const draft = m.edits.find((d) => d.id === p.id);
  const source = draft?.source ?? f.source;
  const reviewMode = m.studioTab === "Review" && !!draft;
  const { icon, button } = ui(h);
  const act = send({
    _tag: "FactoryEdit",
    id: p.id,
    source,
    revision: draft?.revision ?? p.revision,
    save: reviewMode,
  });
  return h.div.class("studio").children(
    h.div.class("studio-nav").children(
      h.span.class("line").children(icon("Workflow"), h.strong(f.name)),
      ["Stages", "YAML"].map((t) =>
        button(
          t,
          set("studioTab", t),
          undefined,
          "plain" + (t === m.studioTab ? " selected" : ""),
        ),
      ),
      h.div
        .class("right")
        .children(
          draft &&
            button("Reset", Msg.ResetSource(), undefined, "plain", m.busy),
          button(
            reviewMode ? "Save factory" : "Review changes",
            act,
            reviewMode ? "Check" : "FileDiff",
            "btn primary",
            !draft || m.busy || !m.online,
          ),
        ),
    ),
    h.div
      .class("source-path")
      .children(
        icon("FileCode2", 14),
        h.code(f.path),
        h.span(
          (p.id === "global" ? "Global file" : "Project file") +
            (draft ? " · Unsaved draft" : ""),
        ),
      ),
    m.studioTab === "Saved" &&
      h.div
        .class("saved line")
        .children(
          icon("CircleCheck"),
          "Factory saved. Existing runs keep their original blueprint.",
        ),
    m.studioTab === "YAML"
      ? h.textarea
          .class("yaml-editor")
          .attrs({ "aria-label": "Factory YAML", spellcheck: "false" })
          .disabled(m.busy)
          .value(source)
          .on("input", (e) => Msg.ChangeSource({ source: e.value }))
      : reviewMode
        ? h.div
            .class("studio-review scroll")
            .children(
              h.div
                .class("line green")
                .children(icon("CircleCheck"), "Blueprint checks passed"),
              h.p(
                p.id === "global"
                  ? "Saving changes the shared factory for all projects using it. Existing threads keep their original workflow."
                  : "Saving updates " +
                      f.path +
                      " in " +
                      p.name +
                      " for new runs. Your current thread keeps its snapshot.",
              ),
              review(h, draft.original, source),
            )
        : editor(h, m, f, source),
  );
}
