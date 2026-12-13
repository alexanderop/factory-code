import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Schema } from "effect";
import { Run } from "../../shared/contracts.ts";
import { Icon } from "./Icon.ts";

const tones = [
  "tw:bg-[#082f28] tw:text-[#72e0c3]",
  "tw:bg-[#251a35] tw:text-[#c4a0f4]",
  "tw:bg-[#162543] tw:text-[#99bfff]",
  "tw:bg-[#38241e] tw:text-[#f2a67d]",
  "tw:bg-[#172d1d] tw:text-[#85d49a]",
];

export function ProjectMark<M>(h: Html.H<M>, name: string) {
  const initials = name.split(/[^a-z0-9]+/i).filter(Boolean);

  const short =
    initials.length > 1 ? initials[0][0] + initials[1][0] : name.slice(0, 2);

  const shade =
    Array.from(name).reduce((a, c) => a + c.charCodeAt(0), 0) % tones.length;

  return h.span
    .class(
      "tw:grid tw:size-[16px] tw:flex-none tw:place-items-center tw:rounded-[4px] tw:text-[8px] tw:font-[650] tw:tracking-[-0.2px]",
      tones[shade],
    )
    .attr("aria-hidden", "true")
    .children(short.toUpperCase());
}

const Selection = UiSchema.TaggedEnum({ Selected: { id: Schema.String } });

const meta =
  "tw:flex tw:min-w-0 tw:items-center tw:gap-[6px] tw:text-[12px] tw:leading-[1.45] tw:text-[#949494]";

const states = {
  waiting: { icon: "ShieldCheck", color: "tw:text-attention" },
  completed: { icon: "CircleCheck", color: "tw:text-success" },
  running: { icon: "LoaderCircle", color: "tw:text-attention" },
  failed: { icon: "CircleAlert", color: "tw:text-error" },
  interrupted: { icon: "CircleAlert", color: "tw:text-error" },
  cancelled: { icon: "Circle", color: "" },
} as const;

export const ThreadItem = Html.component({
  name: "ThreadItem",
  props: Schema.Struct({
    id: Schema.String,
    title: Schema.String,
    updated: Schema.Number,
    project: Schema.String,
    selected: Schema.Boolean,
    status: Run.fields.status,
    label: Schema.String,
    location: Schema.String,
    locationIcon: Schema.Literals(["Cloud", "Server", "GitBranch"]),
    workflow: Schema.String,
  }),
  model: Schema.Null,
  message: Selection,
  events: Selection,
}).make({
  init: () => null,
  update: ($, event) => $.emit(event),
  view: (h) => {
    const {
      id,
      title,
      updated,
      project,
      selected,
      status,
      label,
      location,
      locationIcon,
      workflow,
    } = h.props;

    const state = states[status];

    return h.button
      .class(
        "tw:mb-[3px] tw:grid tw:w-full tw:grid-cols-1 tw:gap-[3px] tw:rounded-control tw:px-[10px] tw:py-[9px] tw:text-left tw:font-[450]",
        selected
          ? "tw:bg-rule tw:text-white"
          : "tw:text-[#c5c5c5] tw:hover:bg-[#ffffff0b] tw:hover:text-fg",
      )
      .attrs({
        type: "button",
        title: title + " · " + new Date(updated).toLocaleString(),
      })
      .attr("aria-current", selected ? "true" : undefined)
      .on("click", Selection.Selected({ id }))
      .children(
        h.span
          .class(meta)
          .children(
            ProjectMark(h, project),
            h.span.class("tw:truncate").children(project),
            h.span
              .class(
                "tw:ml-auto tw:flex tw:items-center tw:gap-[4px]",
                state.color,
              )
              .children(Icon(h, state.icon, 13), label),
          ),
        h.span
          .class("tw:truncate tw:text-[14px] tw:tracking-[-0.12px]")
          .children(title),
        h.span.class(meta).children(
          Icon(h, locationIcon, 13),
          h.span.class("tw:truncate").children(location),
          workflow &&
            h.span
              .class("tw:ml-auto tw:flex")
              .attr("title", workflow)
              .children(Icon(h, "Workflow", 14)),
        ),
      );
  },
});
