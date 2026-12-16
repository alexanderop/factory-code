import { isMap, isSeq, parseDocument } from "yaml";

export type Doc = ReturnType<typeof parseDocument>;

export const nodePath = (id: string) =>
  id === "start" ? ["blueprint", "start"] : ["blueprint", "stages", id];

export function routes(doc: Doc, from: string) {
  const key = [...nodePath(from), "to"];
  const to = doc.getIn(key, true);

  return isSeq(to)
    ? to.items.map((_, i) => ({
        from,
        conditional: true,
        to: String(doc.getIn([...key, i, "stage"]) ?? ""),
        when: String(doc.getIn([...key, i, "when"]) ?? ""),
        path: [...key, i, "stage"],
        index: i,
      }))
    : [
        {
          from,
          conditional: false,
          to: String(doc.getIn(key) ?? ""),
          when: "",
          path: key,
          index: 0,
        },
      ];
}

export function spliceStage(
  doc: Doc,
  ids: string[],
  edge: ReturnType<typeof routes>[number],
  name: string,
  worker: string,
) {
  const id = name.trim().toLowerCase().replace(/\s+/g, "-");

  if (
    !/^[a-z][a-z0-9_-]{0,62}$/.test(id) ||
    [...ids, "start", "end", "foreman"].includes(id)
  )
    throw Error(
      "Choose a unique stage name starting with a letter. Use letters, numbers, spaces or hyphens.",
    );
  const output = doc.clone();
  output.setIn(edge.path, id);
  output.setIn(
    nodePath(id),
    output.createNode({
      displayName: name.trim(),
      worker,
      prompt: "Complete " + name.trim() + " and report the result.",
      to: edge.to,
    }),
  );
  const map = output.getIn(["blueprint", "stages"], true);

  if (isMap(map)) {
    const pair = map.items.pop();

    if (pair) map.items.splice(ids.indexOf(edge.from) + 1, 0, pair);
  }

  return { stage: id, source: output.toString({ lineWidth: 0 }) };
}

export function removeStage(doc: Doc, ids: string[], id: string) {
  const edges = routes(doc, id);

  if (
    ids.length === 1 ||
    edges.length !== 1 ||
    edges[0].conditional ||
    edges[0].to === id
  )
    throw Error(
      "Keep at least one stage and an unconditional outgoing route before removing a stage.",
    );
  const output = doc.clone();

  for (const from of ["start", ...ids]) {
    for (const edge of routes(doc, from)) {
      if (edge.to !== id) continue;

      if (from === "start" && edges[0].to === "end")
        throw Error("Choose another entry stage before removing this one.");
      output.setIn(edge.path, edges[0].to);
    }
  }

  output.deleteIn(nodePath(id));

  return {
    stage: edges[0].to === "end" ? ids.find((k) => k !== id)! : edges[0].to,
    source: output.toString({ lineWidth: 0 }),
  };
}

// Move the YAML nodes themselves so extension fields and comments travel with a route.
export function updateRoutes(
  doc: Doc,
  id: string,
  change: "up" | "down" | "remove" | "always" | "add",
  index = 0,
  target = "end",
) {
  const next = doc.clone();
  const key = [...nodePath(id), "to"];
  const list = next.getIn(key, true);

  if (change === "add") {
    if (isSeq(list)) {
      const last = list.items.length - 1;

      const fallback =
        String(next.getIn([...key, last, "when"]))
          .trim()
          .toLowerCase() === "otherwise";

      list.items.splice(
        fallback ? last : last + 1,
        0,
        next.createNode({ stage: target, when: "" }),
      );
    } else {
      next.setIn(
        key,
        next.createNode([
          { stage: String(next.getIn(key) ?? ""), when: "" },
          { stage: target, when: "Otherwise" },
        ]),
      );
    }
  } else if (isSeq(list)) {
    if (change === "always" && list.items.length === 1) {
      next.setIn(key, String(next.getIn([...key, 0, "stage"]) ?? ""));
    } else if (change === "remove" && list.items.length > 1) {
      list.items.splice(index, 1);
    } else if (change === "up" || change === "down") {
      const to = index + (change === "up" ? -1 : 1);

      if (to >= 0 && to < list.items.length)
        list.items.splice(to, 0, ...list.items.splice(index, 1));
    }
  }

  return next.toString({ lineWidth: 0 });
}

export function previewPath(doc: Doc, trail: readonly number[]) {
  const steps: ReturnType<typeof routes> = [];
  const first = routes(doc, "start");

  // Include a fixed entry point without making the user click through Start.
  const fixed =
    first.length === 1 &&
    !first[0].conditional &&
    first[0].to !== "end" &&
    doc.hasIn(["blueprint", "stages", first[0].to]);

  if (fixed) steps.push(first[0]);

  for (const index of trail) {
    const from = steps.at(-1)?.to ?? "start";

    if (from === "end") break;
    const edge = routes(doc, from)[index];

    if (
      !edge ||
      (edge.conditional && !edge.when.trim()) ||
      (edge.to === "end"
        ? from === "start"
        : !doc.hasIn(["blueprint", "stages", edge.to]))
    )
      break;
    steps.push(edge);
  }

  return { steps, fixed };
}
