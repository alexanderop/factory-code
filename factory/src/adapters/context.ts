import { Effect, Schema } from "effect";
import {
  ContextResult,
  references,
  referenceText,
} from "../../shared/context.ts";
import { LookupContext } from "../app/ports.ts";
import { Msg, set } from "../app/model.ts";
import { snapshots } from "../features/composer/bridge.ts";
import { triggerAt } from "../features/context/state.ts";

export const lookupLayer = LookupContext.toLayer(
  Effect.succeed((query) =>
    Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch("/api/context", {
          method: "POST",
          headers: {
            "X-Factory-Code": "1",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(query),
          signal,
        });

        const payload: unknown = await response.json();

        if (!response.ok)
          throw Error(Schema.decodeUnknownSync(Schema.String)(payload));

        return Msg.ContextReceived({
          query,
          result: Schema.decodeUnknownSync(ContextResult)(payload),
          error: "",
        });
      },
      catch: (error) =>
        Msg.ContextReceived({
          query,
          result: null,
          error:
            error instanceof Error ? error.message : "Context unavailable.",
        }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);

function fieldAt(target: EventTarget | null) {
  if (!(target instanceof Element) || target.closest("[inert]")) return;
  const host = target.closest<HTMLElement>("[data-context-owner]");
  const field = host?.querySelector<HTMLElement>(".message-input,.queue-input");

  if (!field || !host?.dataset.contextOwner) return;
  const rich = snapshots.get(field);

  if (rich) return rich;

  if (!(field instanceof HTMLTextAreaElement) || field.disabled) return;

  return {
    id: host.dataset.contextOwner,
    read: () => field.value,
    selection: () => ({ from: field.selectionStart, to: field.selectionEnd }),
    point: () => null,
    insert: (from: number, to: number, text: string) => {
      field.focus();
      field.setRangeText(text, from, to, "end");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    },
  };
}

function insert(target: Element, value: string, drop?: DragEvent) {
  const field = fieldAt(target);

  if (!field || (drop && target.closest("[data-context-remote]"))) return;
  const text = field.read();
  const menu = target.closest<HTMLElement>(".context-menu");
  const pos = drop ? field.point(drop.clientX, drop.clientY) : null;
  let { from, to } = field.selection();

  if (pos !== null) from = to = pos;

  if (menu) {
    const raw = menu.dataset.raw ?? "";
    const start = Number(menu.dataset.from);

    if (text.slice(start, from) !== raw || from !== to) return;
    from = start;
  }

  const prefix = from && !/[\s([{]/.test(text[from - 1]) ? " " : "";
  const suffix = /\s/.test(text[to] ?? "") ? "" : " ";
  field.insert(from, to, prefix + value + suffix);
}

const mime = "application/x-factory-thread";

export function contextEvents(emit: (message: Msg) => void) {
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  const hide = () => emit(Msg.FindContext({ trigger: null }));

  function choose(option: HTMLElement, value: string) {
    if (option.dataset.openCommand) emit(Msg.OpenCommand({ value }));
    else {
      insert(option, value);
      hide();
    }
  }

  window.addEventListener(
    "input",
    (e) => {
      const field = e.target;

      if (!(field instanceof HTMLTextAreaElement)) return;
      const id = fieldAt(field)?.id;

      if (id) {
        // The workspace can rerender during capture. Commit the new value first.
        const trigger = triggerAt(id, field.value, field.selectionStart);

        if (
          !trigger &&
          !field.closest(".context-host")?.querySelector(".context-menu")
        )
          return;
        emit(set(id.startsWith("queue/") ? "queueText" : "draft", field.value));
        emit(
          Msg.FindContext({
            trigger,
          }),
        );
      }
    },
    options,
  );

  window.addEventListener(
    "keydown",
    (e) => {
      if (e.isComposing || !(e.target instanceof Element)) return;

      const menu = e.target
        .closest("[data-context-owner]")
        ?.querySelector<HTMLElement>(".context-menu");

      if (!menu) return;
      const count = Number(menu.dataset.count);
      const active = Number(menu.dataset.active);
      const option = menu.querySelector<HTMLElement>('[aria-selected="true"]');

      if (e.key === "Escape") hide();
      else if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      else if (count && (e.key === "ArrowDown" || e.key === "ArrowUp"))
        emit(
          Msg.MoveContext({
            index: (active + count + (e.key === "ArrowDown" ? 1 : -1)) % count,
          }),
        );
      else if (
        option?.dataset.insertContext &&
        (e.key === "Tab" || e.key === "Enter")
      ) {
        if (
          e.key === "Enter" &&
          !option.dataset.openCommand &&
          option.dataset.insertContext === menu.dataset.raw &&
          !option.dataset.insertContext.startsWith("@")
        ) {
          hide();

          return;
        }

        choose(option, option.dataset.insertContext);
      } else {
        if (
          ["ArrowLeft", "ArrowRight", "Enter", "Tab", "Home", "End"].includes(
            e.key,
          )
        )
          hide();

        return;
      }

      e.preventDefault();
      e.stopPropagation();
    },
    options,
  );

  window.addEventListener(
    "pointerdown",
    (e) => {
      if (
        e.target instanceof Element &&
        !e.target.closest(".context-menu") &&
        document.querySelector(".context-menu")
      )
        hide();
    },
    options,
  );

  window.addEventListener(
    "mousedown",
    (e) => {
      if (
        e.target instanceof Element &&
        e.target.closest("[data-insert-context]")
      )
        e.preventDefault();
    },
    options,
  );

  window.addEventListener(
    "click",
    (e) => {
      if (!(e.target instanceof Element)) return;
      const option = e.target.closest<HTMLElement>("[data-insert-context]");

      if (option?.dataset.insertContext) {
        choose(option, option.dataset.insertContext);
      }

      const raw =
        e.target.closest<HTMLElement>("[data-context-ref]")?.dataset.contextRef;

      const ref = raw && references(raw)[0]?.ref;

      if (ref) emit(Msg.InspectContext({ ref }));
    },
    options,
  );

  window.addEventListener(
    "paste",
    (e) => {
      if (
        !(e.target instanceof Element) ||
        e.target.closest("[data-context-remote]") ||
        !fieldAt(e.target) ||
        e.clipboardData?.files.length
      )
        return;

      const url = URL.parse(
        e.clipboardData?.getData("text/plain").trim() ?? "",
      );

      const id =
        url?.origin === location.origin &&
        /^#threads\/([\w-]+)$/.exec(url.hash)?.[1];

      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      insert(e.target, referenceText({ kind: "thread", value: id }));
    },
    options,
  );
  window.addEventListener(
    "dragstart",
    (e) => {
      if (!(e.target instanceof Element)) return;

      const id =
        e.target.closest<HTMLElement>("[data-thread-id]")?.dataset.threadId;

      if (id) e.dataTransfer?.setData(mime, id);
    },
    options,
  );
  window.addEventListener(
    "dragover",
    (e) => {
      if (fieldAt(e.target) && e.dataTransfer?.types.includes(mime))
        e.preventDefault();
    },
    options,
  );
  window.addEventListener(
    "drop",
    (e) => {
      if (!(e.target instanceof Element) || !fieldAt(e.target)) return;
      const id = e.dataTransfer?.getData(mime);

      if (!id || !/^[-\w]+$/.test(id)) return;
      e.preventDefault();
      e.stopPropagation();
      insert(e.target, referenceText({ kind: "thread", value: id }), e);
    },
    options,
  );

  return () => controller.abort();
}
