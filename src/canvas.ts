import { nodePath, routes, type Doc } from "./routing.ts";
import { Msg, set, type Model } from "./model.ts";
import { label } from "./contracts.ts";
import { ui, type H } from "./ui.ts";

export function art(id: string) {
  const name = id.toLowerCase().replace(/^bug-fix-/, "");
  for (const [pattern, key] of [
    [/research|investigat|reproduce|triage|discover/, "research"],
    [/review|audit|security/, "shield"],
    [/plan|design|scope/, "plan"],
    [/fix|repair/, "tools"],
    [/implement|build|code|develop/, "terminal"],
    [/test|verify|qa|check/, "testTube"],
    [/ship|deploy|release/, "rocket"],
    [/write|draft|document/, "draft"],
    [/report|summary/, "report"],
    [/intake|collect/, "inbox"],
  ] as const)
    if (pattern.test(name)) return key;
  return "handoff";
}
export function canvas(
  h: H,
  m: Model,
  doc: Doc,
  ids: string[],
  active: string,
  title: (id: string) => string,
) {
  const { icon, button } = ui(h);
  const links = ["start", ...ids].flatMap((k) => routes(doc, k));
  const order = ["start"];
  const seen = new Set<string>(order);
  for (const from of order) {
    for (const { to } of routes(doc, from))
      if (ids.includes(to) && !seen.has(to)) {
        order.push(to);
        seen.add(to);
      }
  }
  order.push(...ids.filter((k) => !seen.has(k)), "end");
  const zoom = Number(m.zoom);
  const y = (i: number) =>
    i === 0 ? 36 : i === order.length - 1 ? i * 110 + 4 : 20 + i * 110;
  const height = y(order.length - 1) + 42;
  const selected = links.find((e) => e.from + ":" + e.index === m.insertFrom);
  const labelFor = (key: string) =>
    key === "start" || key === "end" ? label(key) : title(key);
  // Branch-heavy graphs share destinations and revisit earlier stages. Keep
  // each rule next to its source instead of drawing crossing wires over nodes.
  if (links.some((edge) => edge.conditional)) {
    return h.div.class("map-pane").children(
      h.div
        .class("trace-toolbar apart")
        .children(
          h.span
            .class("line")
            .children(icon("GitBranch", 15), ids.length + " stages"),
          button("Explore paths", Msg.Trace({ trail: [] }), "Play", "plain"),
        ),
      h.div.class("route-overview scroll").children(
        ["start", ...ids].map((key) => {
          const edges = routes(doc, key);
          return h.div
            .class("overview-card", active === key && "picked")
            .children(
              h.button
                .class("overview-head")
                .attr(
                  "aria-label",
                  key === "start"
                    ? "Start"
                    : "Edit " +
                        title(key) +
                        (ids.some((k) => k !== key && title(k) === title(key))
                          ? " · " + key
                          : ""),
                )
                .on("click", set("editStage", key))
                .children(
                  key === "start"
                    ? icon("Play", 16)
                    : h.svg
                        .class("stage-art")
                        .attrs({ viewBox: "0 0 64 64", "aria-hidden": "true" })
                        .children(
                          h.use.attr("href", "/workflow.svg#" + art(key)),
                        ),
                  h.span.children(h.strong(labelFor(key)), h.code(key)),
                  !seen.has(key) && icon("CircleAlert", 14),
                  doc.hasIn([...nodePath(key), "gates"]) &&
                    icon("ShieldCheck", 15),
                  icon("Pencil", 13),
                ),
              edges.map((edge) =>
                h.div.class("overview-edge").children(
                  h.button
                    .disabled(edge.to === "end" || !ids.includes(edge.to))
                    .on("click", set("editStage", edge.to))
                    .children(
                      h.span
                        .class("route-index")
                        .children(String(edge.index + 1)),
                      h.span(
                        edge.when ||
                          (edge.conditional ? "Missing condition" : "Always"),
                      ),
                      icon("ArrowRight", 13),
                      h.code(edge.to),
                    ),
                  button(
                    "Insert between " +
                      labelFor(key) +
                      " and " +
                      labelFor(edge.to) +
                      (edges.length > 1 ? " on route " + (edge.index + 1) : ""),
                    Msg.Insert({ from: key + ":" + edge.index }),
                    "Plus",
                    "icon-only",
                  ),
                ),
              ),
            );
        }),
      ),
    );
  }
  return h.div.class("map-pane").children(
    h.div
      .class("map-tools apart")
      .children(
        h.span
          .class("line")
          .children(icon("Workflow", 15), ids.length + " stages"),
        h.div
          .class("line")
          .children(
            button(
              "Zoom out",
              set("zoom", String(zoom - 10)),
              "Minus",
              "icon-only",
              zoom <= 60,
            ),
            button(zoom + "%", set("zoom", "100"), undefined, "plain"),
            button(
              "Zoom in",
              set("zoom", String(zoom + 10)),
              "Plus",
              "icon-only",
              zoom >= 150,
            ),
          ),
      ),
    h.div.class("map-scroll scroll").children(
      h.div
        .class("map-layer")
        .style({ height: height + "px", "--zoom": String(zoom / 100) })
        .children(
          links.map((edge) => {
            const i = order.indexOf(edge.from),
              j = order.indexOf(edge.to);
            if (j < 0) return false;
            const straight = j === i + 1,
              loop = j <= i;
            const x = 208,
              dir = loop ? -1 : 1;
            const a = straight
              ? y(i) + (i ? 34 : 17)
              : y(i) + (i === j ? 11 : 0);
            const b = straight
              ? y(j) - (edge.to === "end" ? 17 : 34)
              : y(j) - (i === j ? 11 : 0);
            const endX = straight
              ? x
              : x + dir * (edge.to === "end" ? 47 : 138);
            const startX = straight ? x : x + dir * (i === 0 ? 47 : 138);
            const side = x + dir * (170 + (edge.index % 3) * 12);
            const corner = dir * 10;
            const d = straight
              ? `M208 ${a} V${b}`
              : `M${startX} ${a} H${side - corner} q${corner} 0 ${corner} ${corner} V${b - corner} q0 ${corner} ${-corner} ${corner} H${endX}`;
            const insert = edge.from + ":" + edge.index;
            const caption =
              "Insert between " +
              labelFor(edge.from) +
              " and " +
              labelFor(edge.to);
            return h.div
              .class("wire", loop && "loop", active === edge.from && "lit")
              .children(
                h.svg
                  .attrs({
                    width: "416",
                    height: String(height),
                    "aria-hidden": "true",
                    fill: "none",
                    stroke: "currentColor",
                    "stroke-width": "1.5",
                  })
                  .children(
                    h.path.attrs({ d }),
                    h.path.attrs({
                      d: straight
                        ? "M204 " + (b - 6) + " l4 5 4 -5"
                        : "M" +
                          (endX + dir * 6) +
                          " " +
                          (b - 4) +
                          " l" +
                          -dir * 5 +
                          " 4 " +
                          dir * 5 +
                          " 4",
                    }),
                  ),
                h.button
                  .class(
                    "map-insert",
                    selected === edge && "lit",
                    !!edge.when && straight && "conditional",
                  )
                  .style({
                    left: (straight ? x : side) + "px",
                    top: (a + b) / 2 + "px",
                  })
                  .attrs({
                    "aria-label": caption,
                    title: (edge.when ? edge.when + " · " : "") + caption,
                  })
                  .on("click", Msg.Insert({ from: insert }))
                  .children(
                    icon("Plus", 12),
                    straight &&
                      edge.when &&
                      h.span.class("truncate").children(edge.when),
                  ),
              );
          }),
          order.map((k, i) => {
            const position = { top: y(i) + "px" };
            if (k === "end")
              return h.span
                .class("map-terminal finish")
                .style(position)
                .children(icon("CircleCheck", 14), "End");
            if (k === "start")
              return h.button
                .class("map-terminal", active === k && "picked")
                .style(position)
                .on("click", set("editStage", k))
                .children(icon("Play", 13), "Start");
            const path = nodePath(k),
              worker = String(doc.getIn([...path, "worker"]) ?? "");
            const badge = doc.hasIn([...path, "gates"]),
              count = routes(doc, k).length;
            return h.button
              .key(k)
              .class(
                "map-node",
                active === k && "picked",
                !seen.has(k) && "detached",
              )
              .style(position)
              .attrs({
                "aria-label": "Edit " + title(k),
                "aria-pressed": String(active === k),
                title: !seen.has(k) ? "Unreachable from Start" : title(k),
              })
              .on("click", set("editStage", k))
              .children(
                h.svg
                  .class("stage-art")
                  .attrs({ viewBox: "0 0 64 64", "aria-hidden": "true" })
                  .children(
                    h.use.attr(
                      "href",
                      "/workflow.svg#" + art(k + " " + worker),
                    ),
                  ),
                h.span
                  .class("node-info")
                  .children(
                    h.strong.class("truncate").children(title(k)),
                    h.small.class("truncate").children(worker),
                  ),
                !seen.has(k) && icon("CircleAlert", 14),
                count > 1 &&
                  h.span
                    .class("gate-badge")
                    .children(icon("GitBranch", 12), String(count)),
                badge &&
                  h.span
                    .class("gate-badge")
                    .children(icon("ShieldCheck", 12), "Gate"),
              );
          }),
        ),
    ),
  );
}
