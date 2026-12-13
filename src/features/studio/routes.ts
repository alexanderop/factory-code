import { Button, Icon } from "../../components/controls.ts";
import { isMap, isSeq } from "yaml";
import { art } from "./canvas.ts";
import { nodePath, routes, previewPath, type Doc } from "./routing.ts";
import { label } from "../../../shared/contracts.ts";
import { Msg, set, type Model } from "../../app/model.ts";
import { type H } from "../../app/ui.ts";
import "./routes.css";

export function routePreview(h: H, m: Model, doc: Doc) {
  const stages = doc.getIn(["blueprint", "stages"], true);

  if (doc.errors.length || !isMap(stages) || !stages.items.length)
    return h.div.class("studio-warning").children(
      h.p(doc.errors[0]?.message ?? "No stages to preview."),
      Button(h, {
        label: "Edit YAML",
        onClick: set("studioTab", "YAML"),
        icon: "FileCode2",
      }),
    );
  const ids = stages.items.map((pair) => String(pair.key));
  const { steps, fixed } = previewPath(doc, m.trail);
  const trail = steps.slice(Number(fixed)).map((e) => e.index);
  const current = steps.at(-1)?.to ?? "start";
  const finished = current === "end";

  const name = (key: string) =>
    String(doc.getIn([...nodePath(key), "displayName"]) || label(key));

  const worker = (key: string) =>
    String(doc.getIn([...nodePath(key), "worker"]) ?? "");

  const glyph = (key: string) =>
    h.svg
      .class("stage-art")
      .attrs({ viewBox: "0 0 64 64", "aria-hidden": "true" })
      .children(
        h.use.attr("href", "/workflow.svg#" + art(key + " " + worker(key))),
      );

  const gates = doc.getIn([...nodePath(current), "gates"], true);
  const choices = finished ? [] : routes(doc, current);
  const path = ["start", ...steps.map((e) => e.to)];
  const restart = Msg.Trace({ trail: [] });

  const branchCount = ["start", ...ids].filter((k) =>
    isSeq(doc.getIn([...nodePath(k), "to"], true)),
  ).length;

  return h.div.class("route-preview studio-grid").children(
    h.div.class("map-pane").children(
      h.div.class("trace-toolbar apart").children(
        h.span
          .class("line")
          .children(
            Icon(h, "GitBranch", 15),
            ids.length + " stages · " + branchCount + " decisions",
          ),
        h.div.class("line").children(
          Button(h, {
            label: "Back",
            onClick: Msg.Trace({ trail: trail.slice(0, -1) }),
            icon: "ChevronLeft",
            variant: "plain",
            disabled: !trail.length,
          }),
          Button(h, {
            label: "Restart",
            onClick: restart,
            icon: "RefreshCw",
            variant: "plain",
            disabled: !trail.length,
          }),
        ),
      ),
      h.div
        .class("trace-scroll scroll")
        .key("step-" + steps.length)
        .children(
          h.div.class("trace-tree").children(
            h.div.class("trace-current").children(
              finished
                ? Icon(h, "CircleCheck", 25)
                : current === "start"
                  ? Icon(h, "Play", 22)
                  : glyph(current),
              h.div.children(
                h.h3(finished ? "End" : name(current)),
                h.code(
                  finished
                    ? "Preview complete"
                    : current +
                        (worker(current) && worker(current) !== current
                          ? " · " + worker(current)
                          : ""),
                ),
              ),
              !finished &&
                Button(h, {
                  label: "Edit " + name(current),
                  onClick: set("editStage", current),
                  icon: "Pencil",
                  variant: "icon",
                }),
            ),
            isMap(gates) &&
              gates.items.map(({ key }) =>
                h.div
                  .class("trace-gate")
                  .children(
                    Icon(h, "ShieldCheck", 15),
                    String(
                      doc.getIn([
                        ...nodePath(current),
                        "gates",
                        String(key),
                        "prompt",
                      ]) ?? key,
                    ),
                  ),
              ),
            finished
              ? h.div.class("trace-finish").children(
                  h.p("Reached end in " + steps.length + " transitions."),
                  Button(h, {
                    label: "Try another path",
                    onClick: restart,
                    icon: "RefreshCw",
                  }),
                )
              : h.div.class("trace-choices").children(
                  choices.map((edge, i) => {
                    const end = edge.to === "end";

                    const invalid = end
                      ? current === "start"
                      : !ids.includes(edge.to);

                    const returning = path.includes(edge.to);
                    const missing = edge.conditional && !edge.when.trim();

                    return h.button
                      .class(
                        "trace-choice",
                        returning && "returning",
                        end && "terminal",
                      )
                      .attrs({
                        "aria-label":
                          "Follow route " + (i + 1) + " to " + edge.to,
                        title: edge.when || "Always",
                      })
                      .disabled(invalid || missing)
                      .on("click", Msg.Trace({ trail: [...trail, i] }))
                      .children(
                        h.span.class("route-index").children(String(i + 1)),
                        h.span
                          .class("trace-rule")
                          .children(
                            missing
                              ? "Missing condition"
                              : edge.when || "Always",
                          ),
                        Icon(h, returning ? "RotateCcw" : "ArrowRight", 15),
                        h.span
                          .class("trace-target")
                          .children(
                            h.strong(
                              invalid ? "Invalid target" : name(edge.to),
                            ),
                            !end && h.code(edge.to),
                          ),
                        Icon(h, end ? "CircleCheck" : "ChevronRight", 15),
                      );
                  }),
                  !choices.length &&
                    h.p("Add a destination in the stage editor."),
                ),
          ),
        ),
    ),
    h.div.class("trace-sidebar scroll").children(
      h.div
        .class("trace-heading")
        .children(
          h.h3("Path preview"),
          h.p(
            "Choose a route to explore. On a run, the foreman takes the first match in order. This preview runs no agents or commands.",
          ),
        ),
      h.div.class("trace-log").children(
        [...path].reverse().map((key, j) => {
          const i = path.length - 1 - j,
            edge = steps[i - 1];

          const repeat = path.slice(0, i).includes(key);

          return h.div.class("trace-stop", !j && "current").children(
            h.span
              .class("trace-dot")
              .children(
                Icon(h, !j ? "Circle" : repeat ? "RotateCcw" : "Check", 13),
              ),
            h.div.children(
              h.strong(name(key)),
              key !== "start" && key !== "end" && h.code(key),
              edge &&
                h.p(
                  edge.when
                    ? "#" + (edge.index + 1) + " · " + edge.when
                    : "Always",
                ),
            ),
            j > 0 &&
              (i > 0 || !fixed) &&
              Button(h, {
                label: "Return to step " + (i + 1),
                onClick: Msg.Trace({
                  trail: trail.slice(0, i - Number(fixed)),
                }),
                icon: "RotateCcw",
                variant: "icon",
              }),
          );
        }),
      ),
      h.div
        .class("trace-heading")
        .children(h.h4("All stages"), h.p("Open a stage to edit its rules.")),
      ids.map((id) =>
        h.button
          .class("trace-jump", current === id && "current")
          .attr("aria-label", "Open stage " + id)
          .on("click", set("editStage", id))
          .children(
            glyph(id),
            h.span.children(h.strong(name(id)), h.code(id)),
            Icon(h, "GitBranch", 13),
            String(routes(doc, id).length),
          ),
      ),
    ),
  );
}
