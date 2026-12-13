import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Schema } from "effect";
import { Actions, Button, Icon } from "./controls.ts";

export const Decision = UiSchema.TaggedEnum({
  Decided: { approve: Schema.Boolean },
});

export const Approval = Html.component({
  name: "Approval",
  props: Schema.Struct({
    question: Schema.String,
    description: Schema.String,
    disabled: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Decision,
  events: Decision,
}).make({
  init: () => null,
  update: ($, event) => ($.props.disabled ? $.model : $.emit(event)),
  view: (h) => {
    const { question, description, disabled } = h.props;

    return h.section
      .attr("aria-label", "Approval required")
      .class(
        "approval tw:rounded-[15px] tw:border tw:border-solid tw:border-[#2a2a2a] tw:bg-surface tw:px-[18px] tw:py-[15px]",
      )
      .children(
        h.div
          .class(
            "tw:flex tw:items-center tw:gap-[7px] tw:text-[10.5px] tw:font-semibold tw:tracking-[0.95px] tw:text-attention tw:uppercase",
          )
          .children(Icon(h, "Pause", 15), "Approval required"),
        h.h3.class("tw:mt-[9px] tw:mb-[2px] tw:text-[15px]").children(question),
        description &&
          h.p.class("tw:text-[13px] tw:text-muted").children(description),
        Actions(h).children(
          Button(h, {
            label: "Approve & continue",
            onClick: Decision.Decided({ approve: true }),
            icon: "Check",
            variant: "primary",
            disabled,
          }),
          Button(h, {
            label: "Reject",
            onClick: Decision.Decided({ approve: false }),
            icon: "X",
            disabled,
          }),
        ),
      );
  },
});
