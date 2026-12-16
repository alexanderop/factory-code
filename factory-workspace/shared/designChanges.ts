import type { System } from "./design.ts";

type Finding = System["tokens"][number] | System["components"][number];

export interface Change {
  kind: "Token" | "Component" | "Pattern" | "Summary" | "Preview";
  name: string;
  before: string;
  after: string;
  citation: string;
}

function describe(item: Finding) {
  if ("value" in item) {
    const value =
      item.value.trim() === item.resolved.trim()
        ? item.resolved.trim()
        : item.value + " → " + item.resolved;

    return [
      value,
      item.group,
      item.usage,
      item.verified ? "CSS declaration verified" : "Agent citation",
    ].join(" · ");
  }

  return [item.usage, item.states.join(", ")].filter(Boolean).join(" · ");
}

// Line numbers and source hashes may move without changing the design.
export function designChanges(previous: System, current: System) {
  const changes: Change[] = [];

  function compare(
    kind: Change["kind"],
    old: readonly Finding[],
    updated: readonly Finding[],
  ) {
    const remaining = [...old];

    for (const entry of updated) {
      const index = remaining.findIndex(
        (item) => item.name === entry.name && item.source === entry.source,
      );

      const prior = index < 0 ? undefined : remaining.splice(index, 1)[0];
      const before = prior ? describe(prior) : "";
      const after = describe(entry);

      if (before !== after)
        changes.push({
          kind,
          name: entry.name,
          before,
          after,
          citation: entry.source + ":" + entry.line,
        });
    }

    for (const entry of remaining)
      changes.push({
        kind,
        name: entry.name,
        before: describe(entry),
        after: "",
        citation: entry.source + ":" + entry.line,
      });
  }

  compare("Token", previous.tokens, current.tokens);
  compare("Component", previous.components, current.components);
  compare("Pattern", previous.patterns, current.patterns);

  if (previous.summary !== current.summary)
    changes.push({
      kind: "Summary",
      name: "Design summary",
      before: previous.summary,
      after: current.summary,
      citation: "",
    });

  if (previous.showcase !== current.showcase)
    changes.push({
      kind: "Preview",
      name: "Component preview",
      before: previous.showcase ? "Saved preview" : "",
      after: current.showcase ? "Proposed preview" : "",
      citation: "",
    });

  return changes;
}
