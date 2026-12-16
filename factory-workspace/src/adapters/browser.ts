import { readPanels, panelEvents } from "./workspacePanel.ts";
import { outbox, outboxKey } from "./connected.ts";
import {
  formulaSelection,
  copyFormula,
} from "../features/markdown/selection.ts";
import { styleCard } from "../features/appearance/runtime.ts";
import { appearanceModel, appearanceEvents } from "./appearance.ts";
import { pricesKey, readPrices } from "./usage.ts";
import { activityKey, activitySettings } from "./activity.ts";
import { hostOrigin } from "./factoryHost.ts";
import { Answer } from "../../shared/questions.ts";
import { persist, syncStorage } from "./drafts.ts";
import { alertEvents, preferences } from "./notifications.ts";
import { terminalLayouts, terminalEvents } from "./terminalLayout.ts";
import { sidebarEvents, sidebarPreferences } from "./sidebar.ts";
import { pullLinks, pullStorage } from "./pulls.ts";
import { diffEvents, diffSettings } from "./diffs.ts";
import { contextEvents } from "./context.ts";
import { atHistoryEdge } from "../features/composer/history.ts";
import { lastEdit, promptEvents } from "../features/composer/bridge.ts";
import { uploadEvents } from "./uploads.ts";
import { Subscription } from "@effect/ui";
import { Effect, Predicate, Schema as S } from "effect";
import type { BrowserState } from "../app/Workspace.ts";
import {
  Msg,
  set,
  initial,
  currentDrafts,
  activeDraft,
  Drafts,
  FileDraft,
  Stash,
  type Model,
} from "../app/model.ts";
import { pickerKey } from "../features/models/navigation.ts";
import { defaultKeys } from "../features/shortcuts/shortcuts.ts";
import {
  SaveKeys,
  SaveStash,
  CopyText,
  CopyLink,
  SaveRichText,
} from "../app/ports.ts";

const storage = "factory-code.shortcuts.v1";

const parseBindings = S.decodeSync(S.fromJsonString(S.JsonObject));

function bindings(): Record<string, string> {
  try {
    const saved = parseBindings(localStorage.getItem(storage) ?? "{}");

    // A new default must never take over an existing custom binding.
    const claimed = new Set(Object.keys(defaultKeys).map((id) => saved[id]));

    return Object.fromEntries(
      Object.entries(defaultKeys).map(([id, key]) => {
        if (Predicate.isString(saved[id])) return [id, saved[id]];

        return [id, claimed.has(key) ? "" : key];
      }),
    );
  } catch {
    return defaultKeys;
  }
}

const fileKey = "factory-code.unsaved-files.v1";

const decodeFiles = S.decodeSync(
  S.fromJsonString(
    S.Struct({
      database: S.String,
      documents: S.Array(FileDraft),
    }),
  ),
);

function restoreFiles() {
  try {
    const raw = sessionStorage.getItem(fileKey);

    if (raw) return decodeFiles(raw);
  } catch {
    /* Invalid or unavailable session storage. */
  }
}

const draftKey = "factory-code.drafts.v1";

const decodeDrafts = S.decodeSync(
  S.fromJsonString(
    S.Struct({
      draftDatabase: S.String,
      draftFocus: S.optionalKey(S.String),
      drafts: Drafts,
      questionPages: S.optionalKey(S.Record(S.String, S.Int)),
      questionDrafts: S.optionalKey(S.Record(S.String, Answer)),
    }),
  ),
);

function restoreDrafts() {
  try {
    const saved = sessionStorage.getItem(draftKey);

    if (saved) return decodeDrafts(saved);
  } catch {
    /* Storage can be disabled or stale. */
  }

  return { drafts: {}, draftDatabase: "" };
}

function takeLink() {
  if (!/^#(?:new(?:\?|$)|threads\/)/.test(window.location.hash)) return "";
  const link = "http://127.0.0.1/" + window.location.hash;
  history.replaceState(null, "", window.location.pathname);

  return link;
}

export const copyTextLayer = CopyText.toLayer(
  Effect.succeed(({ key, text }) =>
    Effect.promise(async () => {
      try {
        await navigator.clipboard.writeText(text);

        return Msg.CopiedText({ key, error: "" });
      } catch {
        return Msg.CopiedText({
          key: "",
          error: "Clipboard unavailable. Select the text to copy it manually.",
        });
      }
    }),
  ),
);

export const copyLinkLayer = CopyLink.toLayer(
  Effect.succeed(({ fragment, literal }) =>
    Effect.promise(async () => {
      const url = literal ? fragment : window.location.origin + "/#" + fragment;

      try {
        await navigator.clipboard.writeText(url);

        return Msg.LinkReady({ url, copied: true });
      } catch {
        return Msg.LinkReady({ url, copied: false });
      }
    }),
  ),
);

const stashKey = "factory-code.stash.v1";
const decodeStash = S.decodeSync(S.fromJsonString(Stash));

function readStash() {
  return decodeStash(localStorage.getItem(stashKey) ?? "[]");
}

function savedPrompts() {
  try {
    return readStash();
  } catch {
    return [];
  }
}

export const saveStashLayer = SaveStash.toLayer(
  Effect.succeed(({ thread, project, text, remove, attachments }) =>
    Effect.try({
      try: () => {
        const current = readStash();

        const stash = remove
          ? current.filter((item) => item.id !== remove)
          : [
              { id: crypto.randomUUID(), time: Date.now(), text, attachments },
              ...current,
            ];

        if (stash.length > 100)
          throw Error("Your stash is full. Delete a prompt to make room.");
        localStorage.setItem(stashKey, JSON.stringify(stash));

        return Msg.StashSaved({ thread, project, text, stash, attachments });
      },
      catch: () =>
        Msg.Error({
          message:
            "Could not change the prompt stash. Check browser storage and the 100-prompt limit.",
        }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);

const composerSetting = "factory-code.richText.v1";

function richText() {
  try {
    return localStorage.getItem(composerSetting) !== "false";
  } catch {
    return true;
  }
}

export const saveRichTextLayer = SaveRichText.toLayer(
  Effect.succeed(({ enabled }) =>
    Effect.sync(() => {
      try {
        localStorage.setItem(composerSetting, String(enabled));

        return Msg.RichTextChanged({ enabled, error: "" });
      } catch {
        return Msg.RichTextChanged({
          enabled,
          error:
            "The preference will reset after reload. Browser storage is unavailable.",
        });
      }
    }),
  ),
);

export function browserModel(): Model {
  const files = restoreFiles();
  const drafts = restoreDrafts();

  return {
    ...initial,
    ...drafts,
    documents: files?.documents ?? [],
    fileDatabase: files?.database ?? "",
    outbox: outbox(),
    alerts: { ...initial.alerts, settings: preferences() },
    ...appearanceModel(),
    prices: readPrices(),
    activity: activitySettings(),
    richText: richText(),
    diffs: diffSettings(),
    pullStorage: pullStorage(),
    incoming: takeLink(),
    stash: savedPrompts(),
    keys: bindings(),
    ...sidebarPreferences(),
    sidebarNow: Date.now(),
    terminals: terminalLayouts(),
    panels: readPanels(),
    viewport: window.innerWidth,
    embedded: !!hostOrigin(),
    side: !hostOrigin(),
    desktop: !!window.factoryCodeDesktop,
    mac:
      window.factoryCodeDesktop?.mac ??
      /Mac|iPhone|iPad/.test(navigator.platform),
  };
}

export const saveKeysLayer = SaveKeys.toLayer(
  Effect.succeed(({ keys }) =>
    Effect.try({
      try: () => {
        localStorage.setItem(storage, JSON.stringify(keys));

        return Msg.KeysSaved({ keys });
      },
      catch: () => Msg.KeysFailed(),
    }).pipe(Effect.catch((message) => Effect.succeed(message))),
  ),
);

const punctuation = new Map([
  ["Enter", "enter"],
  ["Slash", "/"],
  ["Comma", ","],
  ["BracketLeft", "["],
  ["BracketRight", "]"],
  ["Period", "."],
  ["Backquote", "`"],
]);

export function chord(e: KeyboardEvent) {
  if (e.isComposing || e.defaultPrevented || (!e.metaKey && !e.ctrlKey))
    return "";

  const key = e.code.startsWith("Key")
    ? e.code.slice(3).toLowerCase()
    : e.code.startsWith("Digit")
      ? e.code.slice(5)
      : /^F(?:[1-9]|1\d|2[0-4])$|^Arrow(?:Up|Right|Down|Left)$/.test(e.code)
        ? e.code.toLowerCase()
        : punctuation.get(e.code);

  return key
    ? ["mod", e.altKey && "alt", e.shiftKey && "shift", key]
        .filter(Boolean)
        .join("+")
    : "";
}

const isFrameMessage = S.is(
  S.Union([
    S.Struct({ type: S.Literal("factory-colors-ready") }),
    S.Struct({ type: S.Literal("factory-collapse") }),
    S.Struct({ type: S.Literal("factory-size"), height: S.Number }),
  ]),
);

// Keep the window listener attached during rebinding. Cancellation must happen
// inside the original keyboard event, using the latest workspace state.
export function browserEvents(state: BrowserState) {
  return Subscription.direct<typeof state, Msg>(
    "browser",
    undefined,
    state,
    (_, controls) => {
      const emit = (msg: Msg) => controls.enter(() => controls.emit(msg));
      const disposeAppearance = appearanceEvents(emit);
      const disposeAlerts = alertEvents(emit);
      const disposeUploads = uploadEvents(emit);
      const disposePullLinks = pullLinks(emit);
      const disposeSidebar = sidebarEvents(emit);
      const disposePanels = panelEvents(emit);
      const disposeTerminals = terminalEvents(emit);
      const disposeDiff = diffEvents(emit);
      const disposeContext = contextEvents(emit);
      promptEvents.set(document, emit);

      function queueShortcut(e: KeyboardEvent) {
        if ((!e.ctrlKey && !e.metaKey) || e.defaultPrevented || e.isComposing)
          return;
        const target = e.target;

        if (!(target instanceof HTMLElement) || target.closest(".shell-screen"))
          return;
        controls.enter(
          ({ keys, recording, canSendQueued, draft, attachments, mac }) => {
            if (recording || !canSendQueued) return;
            const composing = target.closest(".composer .message-input");

            if (
              !composing &&
              target.closest("input,textarea,[contenteditable=true]")
            )
              return;

            const controlEnter =
              e.ctrlKey &&
              !e.metaKey &&
              !e.shiftKey &&
              !e.altKey &&
              e.key === "Enter" &&
              (!composing || mac || (!draft && !attachments.length));

            if (!controlEnter && chord(e) !== keys.sendQueued) return;
            e.preventDefault();
            e.stopPropagation();

            if (!e.repeat)
              controls.emit(Msg.Shortcut({ command: "sendQueued" }));
          },
        );
      }

      function key(e: KeyboardEvent) {
        controls.enter((state) => {
          const { keys, recording, recall, projectKeys, canReopenTab } = state;

          if (e.isComposing || e.defaultPrevented) return;

          if (
            e.target instanceof HTMLElement &&
            e.target.closest(".shell-screen") &&
            chord(e) !== keys.terminal
          )
            return;

          if (
            e.target instanceof HTMLTextAreaElement &&
            e.target.matches(".message-input")
          ) {
            if (e.key === "Enter" && !e.shiftKey && (e.altKey || e.repeat)) {
              e.preventDefault();

              if (e.altKey && !e.repeat && !e.metaKey && !e.ctrlKey) {
                const field = e.target;
                field.setRangeText(
                  "\n",
                  field.selectionStart,
                  field.selectionEnd,
                  "end",
                );
                field.dispatchEvent(new Event("input", { bubbles: true }));
              }

              return;
            }

            if (chord(e) === "mod+s") {
              e.preventDefault();

              if (!e.repeat) controls.emit(Msg.StashPrompt());

              return;
            }

            if (
              e.altKey &&
              e.key === "ArrowUp" &&
              e.target.selectionStart === 0 &&
              e.target.selectionEnd === 0
            ) {
              e.preventDefault();
              controls.emit(Msg.EditQueued({ item: "" }));

              return;
            }

            if (
              !e.altKey &&
              !e.ctrlKey &&
              !e.metaKey &&
              !e.shiftKey &&
              ((e.key === "ArrowUp" && (!e.target.value || recall >= 0)) ||
                (e.key === "ArrowDown" && recall >= 0)) &&
              atHistoryEdge(e.target, e.key === "ArrowUp")
            ) {
              e.preventDefault();
              controls.emit(Msg.Recall({ older: e.key === "ArrowUp" }));

              return;
            }
          }

          if (
            !recording &&
            chord(e) === "mod+f" &&
            !(e.target instanceof Element && e.target.closest(".file-chat"))
          ) {
            const panel =
              document.querySelector(".dialog") ??
              document.querySelector(".file-view");

            const find = panel?.querySelector<HTMLInputElement>(
              "[data-preview-find], .key-search input",
            );

            const source = panel?.querySelector<HTMLButtonElement>(
              ".viewer-to-source,.pdf-open-find",
            );

            if (find || source) {
              e.preventDefault();

              const focusFind = () => {
                const field = panel?.querySelector<HTMLInputElement>(
                  "[data-preview-find], .key-search input",
                );

                field?.focus();
                field?.select();
              };

              if (source) {
                source.click();
                requestAnimationFrame(focusFind);
              } else focusFind();

              return;
            }
          }

          if (e.key === "Escape") {
            const closeFind =
              e.target instanceof Element &&
              e.target
                .closest(".pdf-reader")
                ?.querySelector<HTMLButtonElement>(".pdf-close-find");

            if (closeFind) {
              e.preventDefault();
              closeFind.click();

              return;
            }

            controls.emit(Msg.Close());

            return;
          }

          if (
            !e.altKey &&
            document.querySelector(".usage-dialog") &&
            !(
              e.target instanceof HTMLElement &&
              e.target.closest(
                ".usage-dialog :is(input,textarea,select,[contenteditable=true])",
              )
            )
          ) {
            const key = e.key.toLowerCase();

            const match =
              e.metaKey || e.ctrlKey
                ? e.shiftKey && /^Digit[1-4]$/.test(e.code)
                  ? e.code.slice(-1)
                  : ""
                : /^[ctl]$/.test(key)
                  ? key
                  : "";

            if (match) {
              e.preventDefault();
              controls.emit(Msg.UsageKey({ key: match }));

              return;
            }
          }

          if (!recording && pickerKey(e)) {
            e.preventDefault();

            return;
          }

          const key = chord(e);

          if (!key || (!recording && key === keys.sendQueued)) return;

          if (!recording && projectKeys[key]) {
            e.preventDefault();

            if (!e.repeat)
              controls.emit(Msg.ScriptRequest({ request: projectKeys[key] }));

            return;
          }

          // Leave the browser's own reopen shortcut alone when there is no tab to restore.
          if (!recording && key === keys.reopenTab && !canReopenTab) return;

          if (
            !recording &&
            !Object.values(keys).includes(key) &&
            !/^mod\+[1-9]$/.test(key)
          )
            return;

          if (
            e.target instanceof HTMLElement &&
            e.target.closest("input,textarea,[contenteditable=true]") &&
            !recording &&
            [
              "mod+a",
              "mod+c",
              "mod+v",
              "mod+x",
              "mod+z",
              "mod+shift+z",
            ].includes(key)
          )
            return;
          e.preventDefault();

          if (!e.repeat) controls.emit(Msg.Key({ chord: key }));
        });
      }

      function frameEvent(e: MessageEvent<unknown>) {
        if (e.origin !== "null" || !isFrameMessage(e.data)) return;

        const frame = Array.from(
          document.querySelectorAll<HTMLIFrameElement>(".html-preview iframe"),
        ).find((f) => f.contentWindow === e.source);

        if (!frame) return;

        if (e.data.type === "factory-colors-ready") styleCard(frame);

        if (e.data.type === "factory-collapse" && frame.closest(".expanded"))
          controls.emit(set("expanded", ""));

        if (
          e.data.type === "factory-size" &&
          Number.isInteger(e.data.height) &&
          e.data.height > 0 &&
          !frame.closest(".expanded")
        )
          frame.height = String(Math.min(20000, Math.max(80, e.data.height)));
      }

      function guardEdits(event: BeforeUnloadEvent) {
        controls.enter((state) => {
          if (!state.documents.some((d) => d.text !== d.draft)) return;
          event.preventDefault();
          event.returnValue = true;
        });
      }

      function saveDrafts() {
        controls.enter((state) => {
          if (!state.database) return;

          try {
            // Reserve space for composer and answer drafts before editor snapshots.
            sessionStorage.removeItem(fileKey);
          } catch {
            /* Session storage may be restricted. */
          }

          try {
            const draftFocus = activeDraft(state);

            const draft = lastEdit(
              document.querySelector(".composer .message-input"),
              draftFocus,
              state.draft,
            );

            sessionStorage.setItem(
              draftKey,
              JSON.stringify({
                draftDatabase: state.database,
                draftFocus,
                questionDrafts: state.questionDrafts,
                questionPages: state.questionPages,
                drafts: persist(
                  state.database,
                  currentDrafts({ ...state, draft }),
                  (msg) => controls.emit(msg),
                ),
              }),
            );
          } catch {
            /* In-memory drafts still work in restricted browser profiles. */
          }

          try {
            const documents = state.documents
              .filter((d) => d.text !== d.draft)
              .map(({ disk: _disk, ...doc }) => doc);

            if (documents.length)
              sessionStorage.setItem(
                fileKey,
                JSON.stringify({ database: state.database, documents }),
              );
          } catch {
            /* The unload guard is still available when storage is full. */
          }
        });
      }

      function syncStash(e: StorageEvent) {
        if (e.key === null || e.key === outboxKey)
          emit(Msg.SyncOutbox({ items: outbox() }));

        if (e.key === null || e.key === pricesKey)
          emit(Msg.PricesSaved({ prices: readPrices(), error: "" }));

        if (e.key === null || e.key === activityKey)
          emit(Msg.ActivitySaved({ settings: activitySettings(), error: "" }));
        controls.enter((state) =>
          syncStorage(e, state.database, currentDrafts(state), (msg) =>
            controls.emit(msg),
          ),
        );

        if (e.key === composerSetting || e.key === null)
          controls.enter(() =>
            controls.emit(
              Msg.RichTextChanged({ enabled: richText(), error: "" }),
            ),
          );

        if (e.key === stashKey || e.key === null)
          controls.enter(() =>
            controls.emit(Msg.StashChanged({ stash: savedPrompts() })),
          );
      }

      let quoted = false;

      function selection(e: Event) {
        if (e.target instanceof Element && e.target.closest(".cite-reply"))
          return;
        const range = window.getSelection();
        const node = range?.anchorNode;
        const element = node instanceof Element ? node : node?.parentElement;
        const source = element?.closest<HTMLElement>("[data-reply]");

        if (
          source &&
          range &&
          !range.isCollapsed &&
          source.contains(range.focusNode)
        ) {
          const text = (formulaSelection(range) ?? range.toString()).trim();

          if (text) {
            quoted = true;
            controls.enter(() =>
              controls.emit(
                Msg.QuoteSelection({
                  index: Number(source.dataset.reply),
                  text,
                }),
              ),
            );

            return;
          }
        }

        if (!quoted) return;
        quoted = false;
        controls.enter(() =>
          controls.emit(Msg.QuoteSelection({ index: -1, text: "" })),
        );
      }

      window.addEventListener("copy", copyFormula);
      window.addEventListener("pointerup", selection);
      window.addEventListener("keyup", selection);

      function linked() {
        const link = takeLink();

        if (link)
          controls.enter(() => controls.emit(Msg.ReceiveLink({ link })));
      }

      window.addEventListener("hashchange", linked);
      window.addEventListener("storage", syncStash);
      window.addEventListener("beforeunload", guardEdits);
      window.addEventListener("pagehide", saveDrafts);
      window.addEventListener("message", frameEvent);
      window.addEventListener("keydown", queueShortcut, true);
      window.addEventListener("keydown", key);

      return () => {
        promptEvents.delete(document);
        disposeContext();
        disposeSidebar();
        disposePanels();
        disposeTerminals();
        disposeDiff();
        disposePullLinks();
        disposeAppearance();
        disposeAlerts();
        disposeUploads();
        window.removeEventListener("copy", copyFormula);
        window.removeEventListener("pointerup", selection);
        window.removeEventListener("keyup", selection);
        window.removeEventListener("hashchange", linked);
        window.removeEventListener("storage", syncStash);
        window.removeEventListener("beforeunload", guardEdits);
        window.removeEventListener("pagehide", saveDrafts);
        window.removeEventListener("keydown", queueShortcut, true);
        window.removeEventListener("keydown", key);
        window.removeEventListener("message", frameEvent);
      };
    },
  );
}
