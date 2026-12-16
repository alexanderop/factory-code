import { Mount, UiSchema } from "@effect/ui";
import { Effect, Queue, Schema as S, Stream } from "effect";
import { Editor, Theme } from "./state.ts";
import { readTheme } from "./exchange.ts";

export const Edit = UiSchema.TaggedEnum({
  Change: { editor: Editor },
  Receive: { themes: S.Array(Theme) },
  Pick: { index: S.Int },
  Load: {},
  Save: { id: S.String },
  Cancel: {},
  Confirm: { remove: S.Boolean },
  Remove: {},
  Problem: { error: S.String },
  Desktop: { available: S.Boolean },
});

async function installed() {
  const { Packs, unpack } = await import("./pack.ts");

  const { packs: files, current } = S.decodeUnknownSync(
    S.Struct({ packs: Packs, current: S.String }),
  )(await window.factoryCodeDesktop?.themes());

  const themes = files.flatMap((pack) => {
    try {
      return unpack(pack);
    } catch {
      return [];
    }
  });

  if (!themes.length)
    throw Error(
      "No installed VS Code themes found. Choose a JSON file or VSIX instead.",
    );

  const preferred = current.replace(/^Default /, "").toLowerCase();

  const rank = (theme: Theme) =>
    Number(theme.name.toLowerCase() === preferred || theme.name === current);

  return themes.sort(
    (a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name),
  );
}

async function fromFile(file: File) {
  if (/\.vsix$/i.test(file.name))
    return (await import("./pack.ts")).readVsix(file);

  if (file.size > 1_000_000) throw Error("Choose a theme file under 1 MB.");
  const result = readTheme(await file.text());

  if (S.is(S.String)(result)) throw Error(result);

  return [result];
}

// A DOM File stays inside the mount. New input, a paste, another request or
// disposal invalidates an outstanding read before it can modify the draft.
export const importEvents = Mount.makeStream(
  "ThemeFiles",
  { args: { installed: S.Boolean } },
  (node: HTMLElement, initial) =>
    Stream.callback<typeof Edit.Type>(
      Effect.fnUntraced(function* (queue) {
        const c = yield* Effect.acquireRelease(
          Effect.sync(() => new AbortController()),
          (c) => Effect.sync(() => c.abort()),
        );

        const { signal } = c;
        let serial = 0;

        const emit = (event: typeof Edit.Type) =>
          Queue.offerUnsafe(queue, event);

        emit(Edit.Desktop({ available: !!window.factoryCodeDesktop?.themes }));

        async function read(load: () => Promise<Theme[]>) {
          const request = ++serial;

          try {
            const themes = await load();

            if (!signal.aborted && request === serial)
              emit(Edit.Receive({ themes }));
          } catch (e) {
            if (!signal.aborted && request === serial)
              emit(
                Edit.Problem({
                  error:
                    e instanceof Error && e.message.length < 250
                      ? e.message
                      : "Could not read the theme package.",
                }),
              );
          }
        }

        if (initial.installed) void read(installed);
        node.addEventListener(
          "input",
          () => {
            serial++;
          },
          { signal, capture: true },
        );
        node.addEventListener(
          "click",
          (event) => {
            if (!(event.target instanceof Element)) return;

            if (event.target.closest("button")) serial++;

            if (event.target.closest("[data-installed]")) void read(installed);
          },
          { signal, capture: true },
        );
        node.addEventListener(
          "change",
          (event) => {
            const el = event.target;

            if (!(el instanceof HTMLInputElement) || el.type !== "file") return;
            const file = el.files?.[0];
            el.value = "";

            if (file) void read(() => fromFile(file));
          },
          { signal },
        );
      }),
    ),
);
