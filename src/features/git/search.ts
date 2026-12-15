import { Msg, type Model, set } from "../../app/model.ts";
import { focus, type H } from "../../app/ui.ts";
import { Button, inputStyle } from "../../components/controls.ts";
import { matches } from "../../components/diffLines.ts";

export function patchSearch(
  h: H,
  m: Model,
  visible: readonly { body: readonly string[] }[],
) {
  const query = m.diffFind ? m.diffQuery : "";
  let total = 0;

  const offsets = visible.map((f) => {
    const start = total;

    if (query) for (const line of f.body) total += matches(line, query).length;

    return start;
  });

  const index = m.diffIndex % Math.max(1, total);

  const step = (delta: number) =>
    Msg.StepDiff({ index: (index + delta + total) % Math.max(1, total) });

  const panel =
    m.diffFind &&
    h.div.class("diff-search line").children(
      h.input
        .class(inputStyle)
        .attrs({
          "aria-label": "Find in diff",
          placeholder: "Find in diff…",
        })
        .value(query)
        .onMount(focus({}))
        .on("input", (e) => set("diffQuery", e.value))
        .on("keydown", (e) =>
          e.key === "Enter" ? step(e.shift ? -1 : 1) : undefined,
        ),
      h.small
        .attr("role", "status")
        .children(
          total ? index + 1 + " of " + total : query ? "No matches" : "",
        ),
      Button(h, {
        label: "Previous match",
        icon: "ArrowUp",
        variant: "icon",
        disabled: !total,
        onClick: step(-1),
      }),
      Button(h, {
        label: "Next match",
        icon: "ArrowDown",
        variant: "icon",
        disabled: !total,
        onClick: step(1),
      }),
      Button(h, {
        label: "Close diff search",
        icon: "X",
        variant: "icon",
        onClick: Msg.FindDiff({ open: false }),
      }),
    );

  return {
    panel,
    activeFile: total ? offsets.findLastIndex((offset) => offset <= index) : -1,
    props: (i: number) => ({ query, activeHit: index - offsets[i] }),
  };
}
