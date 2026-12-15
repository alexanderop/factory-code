import { Subscription } from "@effect/ui";
import { Schema as S } from "effect";
import { Msg, type Model } from "../app/model.ts";
import { Panels, Surface } from "../features/workspacePanel/schema.ts";
import { panelKey } from "../features/workspacePanel/state.ts";

const storage = "factory-code.workspace-panels.v1";
const decode = S.decodeSync(S.fromJsonString(Panels));
const surface = S.is(Surface);

export function readPanels(): Model["panels"] {
  try {
    const saved = decode(localStorage.getItem(storage) ?? "{}");

    return Object.fromEntries(
      Object.entries(saved).filter(
        ([, p]) =>
          new Set(p.tabs).size === p.tabs.length &&
          (p.active === null ? p.tabs.length === 0 : p.tabs.includes(p.active)),
      ),
    );
  } catch {
    return {};
  }
}

export function panelSync(m: Model) {
  const key = panelKey(m);
  const panel = m.panels[key];

  if (!m.loaded || !panel) return;

  return Subscription.direct<undefined, Msg>(
    "workspace-panels",
    [key, JSON.stringify(panel)],
    undefined,
    () => {
      try {
        const saved = { ...readPanels() };
        delete saved[key];
        localStorage.setItem(
          storage,
          JSON.stringify(
            Object.fromEntries([
              ...Object.entries(saved).slice(-199),
              [key, panel],
            ]),
          ),
        );
      } catch {
        // The in-memory layout remains usable when device storage is disabled.
      }

      return () => {};
    },
  );
}

export function panelEvents(emit: (msg: Msg) => void) {
  const controller = new AbortController();
  const { signal } = controller;
  const tabSelector = "[data-surface-tab]";
  const edge = ".panel-edge";
  let drag: { node: HTMLElement; right: number; width: number } | undefined;
  let moving: string | undefined;

  const width = (value: number) =>
    emit(Msg.PanelWidth({ width: Math.round(value) }));

  document.addEventListener(
    "toggle",
    (event) => {
      const node = event.target;

      if (node instanceof HTMLElement && node.id === "workspace-menu")
        emit(Msg.Details({ open: node.matches(":popover-open") }));
    },
    { signal, capture: true },
  );
  document.addEventListener(
    "click",
    (event) => {
      const node = event.target;

      if (!(node instanceof Element)) return;
      const button = node.closest("button");

      const menu = button?.closest<HTMLElement>(
        ".surface-menu, .workspace-menu",
      );

      if (
        button?.closest(".workspace-servers") &&
        !button.classList.contains("rail-row")
      )
        return;

      if (
        menu &&
        !button?.hasAttribute("popovertarget") &&
        menu.matches(":popover-open")
      ) {
        menu.hidePopover();

        if (menu.id === "action-menu")
          document.getElementById("workspace-menu")?.hidePopover();
      }
    },
    { signal, capture: true },
  );

  document.addEventListener(
    "pointerdown",
    (event) => {
      const node = event.target;

      if (
        !(node instanceof HTMLElement) ||
        !node.matches(edge) ||
        event.button !== 0
      )
        return;
      const panel = node.parentElement;

      if (!panel) return;
      node.setPointerCapture(event.pointerId);
      drag = {
        node,
        right: panel.getBoundingClientRect().right,
        width: panel.offsetWidth,
      };
      event.preventDefault();
    },
    { signal },
  );
  document.addEventListener(
    "pointermove",
    (event) => {
      if (!drag || drag.node !== event.target) return;
      drag.width = Math.max(
        320,
        Math.min(
          Number(drag.node.getAttribute("aria-valuemax")),
          drag.right - event.clientX,
        ),
      );
      drag.node.parentElement?.style.setProperty(
        "--panel-width",
        drag.width + "px",
      );
    },
    { signal },
  );
  document.addEventListener(
    "pointerup",
    () => {
      if (drag?.node.isConnected) width(drag.width);
      drag = undefined;
    },
    { signal },
  );
  document.addEventListener(
    "pointercancel",
    () => {
      if (drag?.node.isConnected) width(drag.width);
      drag = undefined;
    },
    { signal },
  );
  document.addEventListener(
    "dblclick",
    (e) => {
      if (e.target instanceof Element && e.target.matches(edge)) width(0);
    },
    { signal },
  );

  const tabAt = (e: Event) =>
    e.target instanceof Element
      ? e.target.closest<HTMLElement>(tabSelector)
      : null;

  document.addEventListener(
    "auxclick",
    (event) => {
      if (event.button !== 1) return;
      const tab = tabAt(event)?.dataset.surfaceTab;

      if (!surface(tab)) return;
      event.preventDefault();
      emit(Msg.CloseSurface({ tab }));
    },
    { signal },
  );

  document.addEventListener(
    "dragstart",
    (e) => {
      moving = tabAt(e)?.dataset.surfaceTab;

      if (moving) e.dataTransfer?.setData("application/x-factory-tab", moving);
    },
    { signal },
  );
  document.addEventListener(
    "dragover",
    (e) => {
      if (moving && tabAt(e)) e.preventDefault();
    },
    { signal },
  );
  document.addEventListener(
    "dragend",
    () => {
      moving = undefined;
    },
    { signal },
  );
  document.addEventListener(
    "drop",
    (e) => {
      const to = tabAt(e)?.dataset.surfaceTab;

      if (surface(moving) && surface(to)) {
        e.preventDefault();
        emit(Msg.MoveSurface({ tab: moving, to }));
      }

      moving = undefined;
    },
    { signal },
  );

  document.addEventListener(
    "keydown",
    (e) => {
      const node = e.target;

      if (
        !(node instanceof HTMLElement) ||
        e.defaultPrevented ||
        e.isComposing ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        node.closest(
          "input,textarea,select,[contenteditable=true],.shell-screen,[role=dialog]",
        ) ||
        document.querySelector("[role=dialog],:popover-open:not(.surface-menu)")
      )
        return;

      const step =
        Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");

      if (node.matches(edge) && (step || e.key === "Enter")) {
        e.preventDefault();
        width(
          step
            ? Math.max(
                320,
                Math.min(
                  Number(node.getAttribute("aria-valuemax")),
                  Number(node.getAttribute("aria-valuenow")) - step * 32,
                ),
              )
            : 0,
        );

        return;
      }

      if (
        node.matches('.surface-strip [role="tab"]') &&
        (step || (!e.shiftKey && ["Home", "End", "Delete"].includes(e.key)))
      ) {
        e.preventDefault();

        const tabs = Array.from(
          document.querySelectorAll<HTMLElement>(".surface-strip [role=tab]"),
        );

        const tab = node.dataset.surfaceTab;
        const index = tabs.indexOf(node);

        if (e.key === "Delete") {
          if (e.repeat || !surface(tab)) return;

          const target =
            tabs[index + 1] ??
            tabs[index - 1] ??
            document.querySelector<HTMLElement>(".add-surface");

          target?.focus();
          emit(Msg.CloseSurface({ tab }));

          return;
        }

        let next = tabs[(index + step + tabs.length) % tabs.length];

        if (e.key === "Home") next = tabs[0];

        if (e.key === "End") next = tabs[tabs.length - 1];

        const to = next.dataset.surfaceTab;

        if (e.shiftKey && surface(tab) && surface(to))
          emit(Msg.MoveSurface({ tab, to }));
        else {
          next.focus();
          next.click();
        }

        return;
      }

      const picker =
        document.querySelector(".surface-menu:popover-open") ??
        document.querySelector(".surface-launcher");

      if (!picker || picker.closest("[inert]")) return;

      const items = Array.from(
        picker.querySelectorAll<HTMLButtonElement>("button:enabled"),
      );

      const direction =
        Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");

      if (direction && items.length) {
        e.preventDefault();
        const index = items.findIndex((item) => item === node);
        items[
          index < 0
            ? direction > 0
              ? 0
              : items.length - 1
            : (index + direction + items.length) % items.length
        ].focus();
      } else if (!e.repeat) {
        const match = items.find(
          (item) => item.dataset.surfaceKey === e.key.toUpperCase(),
        );

        if (match) {
          e.preventDefault();
          match.click();
        }
      }
    },
    { signal },
  );

  return () => controller.abort();
}
