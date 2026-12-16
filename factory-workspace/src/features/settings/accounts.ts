import { ProviderMark } from "../../components/ProviderMark.ts";
import { Html } from "@effect/ui/html";
import { Mount } from "@effect/ui";
import { Effect, Queue, Schema as S, Stream } from "effect";
import { AccountView, AccountChange } from "../../../shared/accounts.ts";
import { providerName } from "../../../shared/contracts.ts";
import { inputStyle, Actions } from "../../components/controls.ts";
import type { H } from "../../app/ui.ts";

const Events = S.TaggedUnion({
  Loaded: { items: AccountView },
  Failed: { message: S.String },
});

const observe = Mount.makeStream("AccountControls", {}, (node: HTMLElement) =>
  Stream.callback<typeof Events.Type>(
    Effect.fnUntraced(function* (queue) {
      const c = yield* Effect.acquireRelease(
        Effect.sync(() => new AbortController()),
        (c) => Effect.sync(() => c.abort()),
      );

      const { signal } = c;
      let busy = false;

      async function send(change: AccountChange) {
        if (busy || signal.aborted) return;
        busy = true;

        try {
          const response = await fetch("/api/accounts", {
            method: "POST",
            headers: {
              "X-Factory-Code": "1",
              "Content-Type": "application/json",
            },
            body: JSON.stringify(change),
            signal,
          });

          const data: unknown = await response.json();

          if (!response.ok) throw Error(S.decodeUnknownSync(S.String)(data));
          const items = S.decodeUnknownSync(AccountView)(data);
          Queue.offerUnsafe(queue, Events.cases.Loaded.make({ items }));

          if (items.some((p) => p.busy))
            setTimeout(() => {
              if (!signal.aborted) void send(AccountChange.cases.List.make({}));
            }, 1500);

          return true;
        } catch (error) {
          if (!signal.aborted)
            Queue.offerUnsafe(
              queue,
              Events.cases.Failed.make({
                message:
                  error instanceof Error
                    ? error.message
                    : "Unable to manage accounts.",
              }),
            );
        } finally {
          busy = false;
        }
      }

      void send(AccountChange.cases.List.make({}));
      node.addEventListener(
        "click",
        (event) => {
          if (!(event.target instanceof HTMLElement)) return;

          const button = event.target.closest<HTMLButtonElement>(
            "button[data-change]",
          );

          if (!button || busy) return;
          const section = button.closest("section")!;

          const value = (key: string) =>
            section.querySelector<HTMLInputElement>("input[name=" + key + "]")!
              .value;

          const change = S.decodeSync(S.fromJsonString(AccountChange))(
            button.dataset.change!,
          );

          if (
            AccountChange.guards.Remove(change) &&
            !window.confirm(
              "Delete this inactive profile, its local sign-in, secrets and native sessions?",
            )
          )
            return;

          if (AccountChange.guards.Add(change)) {
            void send({ ...change, name: value("name") }).then((ok) => {
              if (ok)
                section.querySelector<HTMLInputElement>(
                  "input[name=name]",
                )!.value = "";
            });

            return;
          }

          if (AccountChange.guards.Secret(change)) {
            const input =
              section.querySelector<HTMLInputElement>("input[name=secret]")!;

            void send({
              ...change,
              name: value("key").trim(),
              value: input.value,
            }).then((ok) => {
              if (ok) input.value = "";
            });

            return;
          }

          if (AccountChange.guards.Server(change) && !change.server.name) {
            try {
              const args = S.decodeSync(S.fromJsonString(S.Array(S.String)))(
                value("args") || "[]",
              );

              void send({
                ...change,
                server: {
                  name: value("server").trim(),
                  command: value("command").trim(),
                  args,
                  secrets: value("keys")
                    .split(",")
                    .map((key) => key.trim())
                    .filter(Boolean),
                  enabled: true,
                },
              });
            } catch {
              Queue.offerUnsafe(
                queue,
                Events.cases.Failed.make({
                  message: "Enter MCP arguments as a JSON list of strings.",
                }),
              );
            }

            return;
          }

          void send(change);
        },
        { signal },
      );
    }),
  ),
);

const Accounts = Html.component({
  name: "ProviderAccounts",
  props: S.Struct({}),
  model: S.Struct({ items: AccountView, error: S.String }),
  message: Events,
}).make({
  init: () => ({ items: [], error: "" }),
  update: ($, event) =>
    Events.guards.Loaded(event)
      ? { items: event.items, error: "" }
      : { ...$.model, error: event.message },
  view: (h, m) => {
    const action = (label: string, change: AccountChange) =>
      h.button
        .class("plain")
        .attrs({ type: "button", "data-change": JSON.stringify(change) })
        .children(label);

    const input = (name: string, label: string, password = false) =>
      h.input.class(inputStyle).attrs({
        "aria-label": label,
        placeholder: label,
        name,
        autocomplete: "off",
        type: password ? "password" : "text",
      });

    const requests = AccountChange.cases;

    return h.div
      .class("provider-accounts")
      .onMount(observe({}))
      .children(
        h.p(
          "Active profiles apply to future local requests. Each account has a separate CLI home. Switching accounts starts a new native history.",
        ),
        m.error && h.p.attr("role", "alert").children(m.error),
        (["codex", "claude-code"] as const).map((provider) => {
          const label = providerName(provider);

          return h.section
            .key(provider)
            .class("side-card")
            .children(
              h.h4.class("line").children(ProviderMark(h, provider, 18), label),
              input("name", label + " account name"),
              Actions(h).children(
                action(
                  "Add " + label + " account",
                  requests.Add.make({ provider, name: "" }),
                ),
                action(
                  "Use " + label + " CLI default",
                  requests.Activate.make({ provider, id: "" }),
                ),
              ),
              m.items.map(
                (p) =>
                  p.provider === provider &&
                  h.section
                    .key(p.id)
                    .class("side-card")
                    .children(
                      h.strong(p.name + (p.active ? " · Active" : "")),
                      h.p
                        .class("tw:break-all tw:select-text")
                        .attr("role", "status")
                        .children(p.status),
                      Actions(h).children(
                        !p.active &&
                          action(
                            "Use " + p.name,
                            requests.Activate.make({ provider, id: p.id }),
                          ),
                        p.busy
                          ? action(
                              "Cancel sign-in",
                              requests.Cancel.make({ id: p.id }),
                            )
                          : action(
                              "Sign in",
                              requests.Login.make({ id: p.id }),
                            ),
                        !p.busy &&
                          action(
                            "Sign out",
                            requests.Logout.make({ id: p.id }),
                          ),
                        !p.active &&
                          !p.busy &&
                          action(
                            "Remove account",
                            requests.Remove.make({ id: p.id }),
                          ),
                      ),
                      h.details.children(
                        h.summary("Secrets · " + p.secrets.length),
                        h.p(
                          "Values are write-only. " +
                            (provider === "codex"
                              ? "Save OPENAI_API_KEY and choose Sign in, or use device sign-in without a key."
                              : "Save ANTHROPIC_API_KEY to use API billing, or sign in with a subscription without a key."),
                        ),
                        p.secrets.map((name) =>
                          action(
                            "Remove " + name,
                            requests.Forget.make({ id: p.id, name }),
                          ),
                        ),
                        input("key", "Secret name"),
                        input("secret", "Secret value", true),
                        action(
                          "Save secret",
                          requests.Secret.make({
                            id: p.id,
                            name: "",
                            value: "",
                          }),
                        ),
                      ),
                      h.details.children(
                        h.summary("MCP servers · " + p.servers.length),
                        h.p(
                          "Only add trusted programs. They run locally with your permissions. Save the same name to replace a server. Keep secret values out of arguments.",
                        ),
                        p.servers.map((server) =>
                          h.div(
                            h.code(
                              server.name +
                                " · " +
                                server.command +
                                " " +
                                JSON.stringify(server.args),
                            ),
                            Actions(h).children(
                              action(
                                server.enabled
                                  ? "Disable " + server.name
                                  : "Enable " + server.name,
                                requests.Server.make({
                                  id: p.id,
                                  server: {
                                    ...server,
                                    enabled: !server.enabled,
                                  },
                                }),
                              ),
                              action(
                                "Remove " + server.name,
                                requests.Disconnect.make({
                                  id: p.id,
                                  name: server.name,
                                }),
                              ),
                            ),
                          ),
                        ),
                        input("server", "MCP server name"),
                        input("command", "Executable"),
                        input("args", "Arguments as JSON"),
                        input("keys", "Secret names separated by commas"),
                        action(
                          "Save MCP server",
                          requests.Server.make({
                            id: p.id,
                            server: {
                              name: "",
                              command: "",
                              args: [],
                              secrets: [],
                              enabled: true,
                            },
                          }),
                        ),
                      ),
                    ),
              ),
            );
        }),
      );
  },
});

export function accountSettings(h: H) {
  return Accounts(h, { key: "accounts", props: {} });
}
