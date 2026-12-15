import { widthEvents } from "./sidebarWidth.ts";
import { sweepEvents } from "./sweep.ts";
import { Effect, Schema as S } from "effect";
import { SaveSidebar } from "../app/ports.ts";
import { Msg } from "../app/model.ts";
import {
  SidebarLayout,
  defaultLayout,
} from "../features/threads/organization.ts";

const key = "factory-code.sidebar.v1";
const Folds = S.Record(S.String, S.Boolean);

const read = S.decodeSync(
  S.fromJsonString(S.Struct({ folded: Folds, layout: SidebarLayout })),
);

export function sidebarPreferences() {
  try {
    const saved = localStorage.getItem(key);

    if (saved) return read(saved);
    const old = localStorage.getItem("factory-code.folds.v1");

    return {
      folded: S.decodeSync(S.fromJsonString(Folds))(old ?? "{}"),
      layout: defaultLayout,
    };
  } catch {
    return { folded: {}, layout: defaultLayout };
  }
}

export const sidebarLayer = SaveSidebar.toLayer(
  Effect.succeed(({ folded, layout }) =>
    Effect.sync(() => {
      try {
        localStorage.setItem(key, JSON.stringify({ folded, layout }));

        return Msg.SidebarSaved({
          folded,
          error: "",
          ...(layout.pinnedProjects && {
            pinnedProjects: layout.pinnedProjects,
          }),
        });
      } catch {
        return Msg.SidebarSaved({
          folded,
          error: "Sidebar preferences could not be saved.",
        });
      }
    }),
  ),
);

export function sidebarEvents(emit: (msg: Msg) => void) {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const mime = "application/x-factory-sidebar";

  window.addEventListener(
    "contextmenu",
    (e) => {
      if (!(e.target instanceof Element)) return;

      const project = e.target.closest<HTMLElement>("[data-project-menu]")
        ?.dataset.projectMenu;

      if (project) {
        e.preventDefault();
        emit(Msg.ManageProject({ id: project, page: "Project menu" }));

        return;
      }

      const key =
        e.target.closest<HTMLElement>("[data-draft-menu]")?.dataset.draftMenu;

      if (key) {
        e.preventDefault();
        emit(Msg.DraftMenu({ key }));

        return;
      }

      const row = e.target.closest<HTMLElement>(".groups [data-sidebar-id]");

      const heading = e.target.closest<HTMLElement>(
        ".groups [data-group-menu]",
      );

      if (!row && !heading) return;
      e.preventDefault();
      emit(
        Msg.OpenGroup({
          id: row?.dataset.sidebarId ?? "",
          heading: heading?.dataset.groupMenu ?? "",
        }),
      );
    },
    options,
  );

  let drag: { id: string; source: string; rail: HTMLElement } | undefined;
  let highlighted: HTMLElement | undefined;

  function clear() {
    highlighted?.classList.remove("drop-group", "drop-before", "drop-after");
    highlighted = undefined;
  }

  function end() {
    clear();
    drag?.rail.classList.remove("dragging-row");
    drag = undefined;
  }

  window.addEventListener(
    "dragstart",
    (e) => {
      if (!(e.target instanceof Element) || !e.dataTransfer) return;
      const rail = e.target.closest<HTMLElement>(".sidebar");

      const id =
        e.target.closest<HTMLElement>("[data-sidebar-id]")?.dataset.sidebarId ??
        "";

      const source =
        e.target.closest<HTMLElement>('[data-group-menu][draggable="true"]')
          ?.dataset.groupMenu ?? "";

      if (!rail || (!id && !source)) return;
      drag = { rail, id, source };
      e.dataTransfer.setData(mime, id || source);

      if (id) rail.classList.add("dragging-row");
    },
    options,
  );

  function dropTarget(e: DragEvent) {
    if (
      !drag ||
      !(e.target instanceof Element) ||
      !e.dataTransfer?.types.includes(mime)
    )
      return;
    const section = e.target.closest<HTMLElement>("[data-drop-group]");
    const heading = section?.dataset.dropGroup;

    if (!section || !heading || !drag.rail.contains(section)) return;
    const { id, source } = drag;

    const onRow =
      !source &&
      !heading.startsWith("project/") &&
      !heading.startsWith("Settled/")
        ? e.target.closest<HTMLElement>("[data-row]")
        : undefined;

    const anchor = onRow?.dataset.row ?? "";

    if (id && anchor === id) return;

    if (
      source &&
      (source === heading ||
        !section.querySelector("[data-group-menu]") ||
        source.split("/")[0] !== heading.split("/")[0])
    )
      return;

    const node = onRow || section;
    const box = node.getBoundingClientRect();

    const after =
      source || anchor
        ? e.clientY >= box.top + box.height / 2
        : !!heading.split("/")[1];

    return { node, after, anchor, heading, id, source };
  }

  window.addEventListener(
    "dragover",
    (e) => {
      const location = dropTarget(e);
      clear();

      if (!location) return;
      e.preventDefault();
      const { node, source, anchor, after } = location;
      highlighted = node;
      node.classList.add(
        source || anchor
          ? after
            ? "drop-after"
            : "drop-before"
          : "drop-group",
      );
    },
    options,
  );
  window.addEventListener("dragleave", clear, options);
  window.addEventListener("dragend", end, options);
  window.addEventListener(
    "drop",
    (e) => {
      const location = dropTarget(e);
      end();

      if (!location) return;
      e.preventDefault();
      const { id, source, anchor, heading, after } = location;
      emit(Msg.DropGroup({ id, source, anchor, heading, after }));
    },
    options,
  );

  const clock = window.setInterval(
    () => emit(Msg.SidebarTime({ now: Date.now() })),
    60000,
  );

  widthEvents(emit, controller.signal);
  const dispose = sweepEvents(emit, controller.signal);

  return () => {
    end();
    dispose();
    window.clearInterval(clock);
    controller.abort();
  };
}
