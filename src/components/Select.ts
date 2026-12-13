import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Schema } from "effect";
import { inputStyle } from "./controls.ts";

export const Selection = UiSchema.TaggedEnum({
  Changed: { value: Schema.String },
});

const Option = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  disabled: Schema.optionalKey(Schema.Boolean),
});

export const Select = Html.component({
  name: "Select",
  props: Schema.Struct({
    label: Schema.String,
    value: Schema.String,
    options: Schema.Array(Option),
    disabled: Schema.optionalKey(Schema.Boolean),
    framed: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Null,
  message: Selection,
  events: Selection,
}).make({
  init: () => null,
  update: ($, event) => {
    const option = $.props.options.find((item) => item.value === event.value);

    if ($.props.disabled || !option || option.disabled) return $.model;

    return $.emit(event);
  },
  view: (h) => {
    const { label, value, options, disabled, framed } = h.props;

    return h.select
      .attr("aria-label", label)
      .class(framed && inputStyle)
      .value(value)
      .disabled(disabled ?? false)
      .on("change", (e) => Selection.Changed({ value: e.value }))
      .children(
        options.map((item) =>
          h.option
            .key(item.value)
            .attr("value", item.value)
            .selected(value === item.value)
            .disabled(item.disabled ?? false)
            .children(item.label),
        ),
      );
  },
});
