import { ProjectProfile } from "../../shared/projectManagement.ts";
import { LinkedIssue } from "../../shared/issues.ts";
import { issueKey } from "./IssueKey.ts";
import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Schema } from "effect";
import { Run } from "../../shared/contracts.ts";
import { Icon } from "./Icon.ts";

const tones = [
  "tw:bg-teal-bg tw:text-teal",
  "tw:bg-purple-bg tw:text-purple",
  "tw:bg-blue-bg tw:text-blue",
  "tw:bg-orange-bg tw:text-orange",
  "tw:bg-green-bg tw:text-green",
];

export function ProjectMark<M>(
  h: Html.H<M>,
  name: string,
  profile?: ProjectProfile,
  image?: string,
) {
  if (image && !profile?.icon && !profile?.color)
    return h.img
      .key(image)
      .class(
        "project-image tw:size-[16px] tw:flex-none tw:rounded-label tw:object-contain",
      )
      .attrs({ src: image, alt: "" });

  const initials = name.split(/[^a-z0-9]+/i).filter(Boolean);

  const short =
    initials.length > 1 ? initials[0][0] + initials[1][0] : name.slice(0, 2);

  const shade =
    Array.from(name).reduce((a, c) => a + c.charCodeAt(0), 0) % tones.length;

  return h.span
    .class(
      "tw:grid tw:size-[16px] tw:flex-none tw:place-items-center tw:rounded-label tw:text-[8px] tw:font-[650] tw:tracking-[-0.2px]",
      tones[
        profile?.color
          ? ProjectProfile.fields.color.literals.indexOf(profile.color) - 1
          : shade
      ],
    )
    .attr("aria-hidden", "true")
    .children(profile?.icon ? Icon(h, profile.icon, 12) : short.toUpperCase());
}

const Selection = UiSchema.TaggedEnum({
  Selected: { id: Schema.String, mark: Schema.Boolean, range: Schema.Boolean },
});

const meta =
  "tw:flex tw:min-w-0 tw:items-center tw:gap-[7px] tw:text-[12.5px] tw:leading-[1.45] tw:text-quiet";

const states = {
  ready: { icon: "GitBranch", color: "tw:text-success" },
  waiting: { icon: "ShieldCheck", color: "tw:text-attention" },
  blocked: { icon: "CircleAlert", color: "tw:text-attention" },
  completed: { icon: "CircleCheck", color: "tw:text-success" },
  running: { icon: "LoaderCircle", color: "tw:text-running" },
  failed: { icon: "CircleAlert", color: "tw:text-error" },
  interrupted: { icon: "CircleAlert", color: "tw:text-error" },
  cancelled: { icon: "Circle", color: "" },
} as const;

export const ThreadItem = Html.component({
  name: "ThreadItem",
  props: Schema.Struct({
    id: Schema.String,
    title: Schema.String,
    issue: Schema.NullOr(LinkedIssue),
    related: Schema.Int,
    updated: Schema.Number,
    project: Schema.String,
    profile: Schema.optionalKey(ProjectProfile),
    image: Schema.optionalKey(Schema.String),
    dropCount: Schema.Int,
    selected: Schema.Boolean,
    unread: Schema.Boolean,
    sidebar: Schema.Boolean,
    marked: Schema.Boolean,
    status: Schema.Union([Run.fields.status, Schema.Literal("blocked")]),
    label: Schema.String,
    age: Schema.String,
    pinned: Schema.Boolean,
    terminal: Schema.Boolean,
    delegated: Schema.Boolean,
    environment: Schema.String,
    location: Schema.String,
    locationIcon: Schema.Literals(["Cloud", "Server", "GitBranch", "Folder"]),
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
      dropCount,
      unread,
      marked,
      sidebar,
      status,
      label,
      age,
      pinned,
      terminal,
      delegated,
      environment,
      location,
      locationIcon,
      workflow,
    } = h.props;

    const state = states[status];

    return h.button
      .class(
        "tw:mb-[3px] tw:grid tw:w-full tw:grid-cols-1 tw:gap-[3px] tw:rounded-control tw:px-[10px] tw:py-[10px] tw:text-left tw:font-normal",
        marked && "marked-thread",
        selected
          ? "tw:bg-rule tw:text-fg"
          : "tw:text-subtle tw:hover:bg-hover tw:hover:text-fg",
      )
      .attrs({
        type: "button",
        draggable: String(
          sidebar || locationIcon === "GitBranch" || locationIcon === "Folder",
        ),
        "data-thread-id":
          locationIcon === "GitBranch" || locationIcon === "Folder" ? id : "",
        title:
          title + " · " + location + " · " + new Date(updated).toLocaleString(),
      })
      .attr("data-sidebar-id", sidebar ? id : undefined)
      .attr("data-upload-owner", dropCount >= 0 ? id : undefined)
      .attr("data-count", dropCount >= 0 ? String(dropCount) : undefined)
      .attr("aria-pressed", sidebar ? String(marked) : undefined)
      .attr("aria-current", selected ? "true" : undefined)
      .on("click", (e) =>
        Selection.Selected({
          id,
          mark: sidebar && (e.meta || e.ctrl || e.shift),
          range: e.shift,
        }),
      )
      .children(
        h.span
          .class(meta, "thread-meta")
          .children(
            h.span
              .class("thread-icon tw:flex tw:items-center tw:gap-[5px]")
              .children(
                pinned && Icon(h, "Pin", 12),
                ProjectMark(h, project, h.props.profile, h.props.image),
              ),
            h.span.class("thread-project tw:truncate").children(project),
            h.span
              .class("thread-status", !age && state.color)
              .children(
                age
                  ? h.span.class("tw:sr-only").children(label)
                  : Icon(h, state.icon, 13),
                age || label,
              ),
          ),
        h.span
          .class(
            "thread-title tw:truncate tw:text-[14.5px] tw:tracking-[-0.12px]",
          )
          .children(
            unread &&
              h.span
                .class("unread-dot")
                .attrs({ role: "img", "aria-label": "Unread" }),
            title,
          ),
        h.span.class(meta, "thread-location").children(
          h.props.issue && issueKey(h, h.props.issue, h.props.related),
          Icon(h, locationIcon, 13),
          h.span
            .class("tw:truncate")
            .children(
              environment || location,
              environment &&
                h.span.class("tw:sr-only").children(" " + location),
            ),
          (terminal || delegated || workflow) &&
            h.span
              .class("tw:ml-auto tw:flex tw:items-center tw:gap-[6px]")
              .children(
                terminal &&
                  h.span
                    .class("tw:flex")
                    .attr("title", "Open terminal")
                    .children(Icon(h, "Terminal", 13)),
                delegated &&
                  h.span
                    .class("tw:flex")
                    .attr("title", "Subagent")
                    .children(Icon(h, "Users", 13)),
                workflow &&
                  h.span
                    .class("tw:flex")
                    .attr("title", workflow)
                    .children(Icon(h, "Workflow", 14)),
              ),
        ),
      );
  },
});
