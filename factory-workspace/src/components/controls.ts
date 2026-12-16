import type { Html } from "@effect/ui/html";
import { Icon, type IconName } from "./Icon.ts";

export { Icon, type IconName };

type ButtonProps<M> = {
  readonly label: string;
  readonly accessibleLabel?: string;
  readonly shortcut?: string;
  readonly onClick: M;
  readonly disabled?: boolean;
  readonly selected?: boolean;
  readonly className?: string;
} & (
  | { readonly variant: "icon"; readonly icon: IconName }
  | {
      readonly variant?: "default" | "plain" | "primary" | "link";
      readonly icon?: IconName;
    }
);

const buttonBase =
  "btn tw:min-h-[32px] tw:rounded-control tw:border tw:border-solid tw:px-[12px] tw:py-[5px] tw:text-[12.5px] tw:font-[550]";

const primary =
  "primary tw:border-accent tw:bg-accent tw:text-on-accent tw:enabled:hover:bg-accent-hover tw:enabled:hover:border-accent-hover";

const normal =
  "tw:border-edge tw:bg-rule tw:enabled:hover:bg-hover tw:enabled:hover:border-outline";

export function Button<M>(h: Html.H<M>, props: ButtonProps<M>) {
  const { variant = "default", label, icon, selected } = props;

  const name = props.accessibleLabel ?? label;

  const styles = {
    icon: "icon-only",
    plain: "plain",
    link: "studio-link",
    default: buttonBase + " " + (selected ? primary : normal),
    primary: buttonBase + " " + primary,
  };

  return h.button
    .class(styles[variant], selected && "selected", props.className)
    .attrs({
      type: "button",
      "aria-label": name,
      title: props.shortcut ? name + " · " + props.shortcut : name,
    })
    .attr("aria-pressed", selected === undefined ? undefined : String(selected))
    .disabled(props.disabled ?? false)
    .on("click", props.onClick)
    .children(icon && Icon(h, icon), variant !== "icon" && label);
}

export const Property = <M>(h: Html.H<M>, title: string, value: string) =>
  h.div
    .class(
      "property-row tw:flex tw:items-start tw:justify-between tw:gap-[16px] tw:border-b tw:border-x-0 tw:border-t-0 tw:border-solid tw:border-rule tw:py-[10px]",
    )
    .children(
      h.small(title),
      h.code
        .class(
          "tw:min-w-0 tw:text-right tw:text-[11.5px] tw:select-all tw:whitespace-pre-wrap",
        )
        .children(value),
    );

export const Actions = <M>(h: Html.H<M>) =>
  h.div.class(
    "actions tw:mt-[15px] tw:flex tw:flex-wrap tw:items-center tw:gap-[8px]",
  );

export const inputStyle =
  "input tw:w-full tw:border tw:border-solid tw:border-outline tw:rounded-control tw:py-[9px] tw:px-[11px] tw:my-[7px] tw:bg-field";

export function Segmented<M, Value extends string | number>(
  h: Html.H<M>,
  label: string,
  current: Value,
  choices: readonly Value[],
  select: (value: Value) => M,
  caption: (value: Value) => string = String,
) {
  return h.div
    .class("segments")
    .attrs({ role: "group", "aria-label": label })
    .children(
      choices.map((value) =>
        h.button
          .key(String(value))
          .attrs({ type: "button", "aria-pressed": String(value === current) })
          .on("click", select(value))
          .children(caption(value)),
      ),
    );
}

interface NavigationProps<M> {
  readonly label: string;
  readonly detail?: string;
  readonly shortcut?: string;
  readonly icon: IconName;
  readonly onClick: M;
  readonly disabled?: boolean;
  readonly current?: boolean;
}

export function NavigationItem<M>(h: Html.H<M>, props: NavigationProps<M>) {
  return h.button
    .class(
      "nav-item tw:flex tw:w-full tw:min-w-0 tw:items-center tw:gap-[12px] tw:rounded-panel tw:border tw:border-solid tw:p-[12px] tw:text-left tw:whitespace-normal",
      props.current === undefined && "tw:mb-[16px] tw:border-edge",
      props.current === false && "tw:mt-[5px] tw:border-transparent",
      props.current
        ? "tw:mt-[5px] tw:border-blue-edge tw:bg-blue-bg tw:text-blue"
        : "tw:hover:bg-hover",
    )
    .attrs({ type: "button", "aria-label": props.label })
    .attr("aria-current", props.current ? "true" : undefined)
    .disabled(props.disabled ?? false)
    .on("click", props.onClick)
    .children(
      Icon(h, props.icon, 18),
      h.span
        .class("tw:min-w-0 tw:flex-1 tw:wrap-anywhere")
        .children(
          h.strong(props.label),
          props.detail &&
            h.small
              .class("tw:mt-[4px] tw:block tw:leading-[1.4]")
              .children(props.detail),
        ),
      props.shortcut
        ? h.kbd(props.shortcut)
        : Icon(h, props.current ? "Check" : "ChevronRight"),
    );
}

export function Switch<M>(
  h: Html.H<M>,
  props: {
    readonly label: string;
    readonly checked: boolean;
    readonly disabled: boolean;
    readonly onToggle: () => M;
  },
) {
  return h.button
    .class("switch", props.checked && "on")
    .attrs({
      type: "button",
      role: "switch",
      "aria-label": props.label,
      "aria-checked": String(props.checked),
    })
    .disabled(props.disabled)
    .on("click", props.onToggle)
    .children(h.i.class("knob"));
}
