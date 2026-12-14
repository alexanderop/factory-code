import {
  mkdirSync,
  writeFileSync,
  renameSync,
  lstatSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { Schema as S } from "effect";
import { Effect, Semaphore } from "effect";
import type { Browser, BrowserContext, Page } from "playwright";
import {
  BrowserAction,
  emptyBrowser,
  type BrowserInfo,
  type BrowserReply,
} from "../../../shared/browser.ts";
import { address, browserTab, interact, type BrowserTab } from "./page.ts";

const manual = BrowserAction.isAnyOf([
  "Access",
  "Reset",
  "Control",
  "Frame",
  "Profile",
]);

const monitor = BrowserAction.isAnyOf([
  "Status",
  "Frame",
  "Control",
  "Access",
  "Reset",
]);

const background = BrowserAction.isAnyOf([
  "Status",
  "Access",
  "Control",
  "Reset",
  "Open",
  "Activate",
  "Close",
]);

function session(context?: BrowserContext) {
  return {
    path: "",
    profile: "",
    lock: Semaphore.makeUnsafe(1),
    context,
    tabs: new Map<string, BrowserTab>(),
    active: "",
    enabled: false,
    taken: false,
    agent: "",
  };
}

type Session = ReturnType<typeof session>;

export interface Grant {
  readonly url: string;
  readonly token: string;
  readonly release: () => void;
}

export function browserHost(home?: string) {
  const sessions = new Map<string, Session>();
  const grants = new Map<string, string>();
  let origin = "";
  let instance: Promise<Browser> | undefined;
  let closed = false;

  async function launch() {
    const { chromium } = await import("playwright");

    const browser = await chromium.launch({
      chromiumSandbox: true,
      timeout: 12000,
    });

    browser.on("disconnected", () => {
      instance = undefined;

      for (const s of sessions.values()) {
        s.context = undefined;
        s.tabs.clear();
        s.active = "";
      }
    });

    return browser;
  }

  function register(s: Session, page: Page) {
    if (s.tabs.size >= 8) {
      void page.close().catch(() => {});

      return;
    }

    const id = crypto.randomUUID();
    const tab = browserTab(page);
    s.tabs.set(id, tab);
    s.active = id;
    page.on("close", () => {
      s.tabs.delete(id);

      if (s.active === id) s.active = Array.from(s.tabs.keys()).at(-1) ?? "";
    });
  }

  async function context(s: Session) {
    if (s.context) return s.context;

    if (
      Array.from(sessions.values()).filter((item) => item.context).length >= 8
    )
      throw Error("Reset another thread browser to free a session.");
    instance ??= launch().catch((error) => {
      instance = undefined;
      throw error;
    });
    const browser = await instance;

    const profile = await browser.newContext({
      ...(s.profile ? { storageState: s.profile } : undefined),
      viewport: emptyBrowser.size,
      serviceWorkers: "block",
      acceptDownloads: false,
      userAgent:
        "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" +
        browser.version() +
        " Safari/537.36 FactoryCodePreview",
    });

    await profile.route("**/*", (route) => {
      const url = new URL(route.request().url());

      return url.origin === origin ||
        !["http:", "https:"].includes(url.protocol)
        ? route.abort()
        : route.continue();
    });
    profile.on("page", (page) => register(s, page));
    profile.on("close", () => {
      if (s.context === profile) s.context = undefined;
    });
    s.context = profile;

    return profile;
  }

  function release(s: Session) {
    grants.delete(s.agent);
    s.agent = "";
    s.taken = false;
  }

  async function reset(s: Session) {
    release(s);
    s.enabled = false;
    s.taken = false;
    await s.context?.close();
    s.context = undefined;
    s.profile = "";
    s.tabs.clear();
    s.active = "";
  }

  function grant(id: string): Grant | undefined {
    const s = sessions.get(id);

    if (closed || !origin || !s?.enabled || s.taken) return;
    release(s);
    const token = crypto.randomUUID();
    s.agent = token;
    grants.set(token, id);

    return {
      url: origin + "/api/agent-browser",
      token,
      release: () => {
        if (s.agent === token) release(s);
      },
    };
  }

  async function describe(
    s: Session,
    servers: readonly string[],
  ): Promise<BrowserInfo> {
    const tab = s.tabs.get(s.active);

    const tabs = await Promise.all(
      Array.from(s.tabs, async ([id, { page }]) => ({
        id,
        title: (await page.title().catch(() => "")).slice(0, 200),
        url: page.url().slice(0, 4096),
      })),
    );

    return {
      tabs,
      active: s.active,
      size: tab?.page.viewportSize() ?? emptyBrowser.size,
      appearance: tab?.appearance ?? "system",
      logs: tab?.logs.slice() ?? [],
      servers,
      enabled: s.enabled,
      taken: s.taken,
      agent: !!s.agent,
    };
  }

  async function perform(
    s: Session,
    action: BrowserAction,
    servers: readonly string[],
    token?: string,
  ): Promise<BrowserReply> {
    if (closed) throw Error("Browser host closed.");

    if (token !== undefined) {
      if (
        !token ||
        s.agent !== token ||
        !s.enabled ||
        s.taken ||
        manual(action)
      )
        throw Error(
          "Browser control is unavailable. Wait for the user to release control.",
        );
    } else if (s.agent && !s.taken && !monitor(action))
      throw Error("Take control before interacting with this tab.");

    const matches = BrowserAction.guards;
    let result = { text: "", image: "" };

    if (matches.Profile(action)) {
      if (!home || !s.path || !/^[a-zA-Z0-9_-]{1,48}$/.test(action.name))
        throw Error("Enter a profile name with letters, numbers, - or _.");
      const root = join(home, "browser-profiles");
      const folder = join(root, s.path);
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const file = join(folder, action.name + ".json");

      if (action.operation === "save") {
        if (!s.context) throw Error("Open a page before saving.");
        const data = await s.context.storageState({ indexedDB: true });
        const temp = file + "." + crypto.randomUUID();
        writeFileSync(temp, JSON.stringify(data), { mode: 0o600, flag: "wx" });
        renameSync(temp, file);
      } else {
        const from =
          action.operation === "import"
            ? join(root, action.name + ".json")
            : file;

        const stat = lstatSync(from, { throwIfNoEntry: false });

        if (!stat?.isFile() || stat.size > 32 * 1024 * 1024)
          throw Error(
            "Choose an existing Playwright storage state under 32 MB.",
          );
        const text = readFileSync(from, "utf8");
        S.decodeSync(
          S.fromJsonString(
            S.Struct({ cookies: S.Array(S.Json), origins: S.Array(S.Json) }),
          ),
        )(text);

        if (from !== file) {
          const temp = file + "." + crypto.randomUUID();
          writeFileSync(temp, text, { mode: 0o600, flag: "wx" });
          renameSync(temp, file);
        }

        await reset(s);
        s.profile = file;

        try {
          await context(s);
        } catch {
          await reset(s);
          throw Error("Profile could not be loaded.");
        }
      }

      result.text =
        "Profile " +
        action.name +
        (action.operation === "save" ? " saved." : " loaded.");
    } else if (matches.Access(action)) {
      s.enabled = action.enabled;
      s.taken = false;

      if (!s.enabled) release(s);
    } else if (matches.Control(action)) {
      s.taken = !!s.agent && action.take;
    } else if (matches.Reset(action)) {
      await reset(s);
    } else if (matches.Open(action)) {
      const url = address(action.url, origin);

      if (s.tabs.size >= 8) throw Error("Close a tab before opening another.");
      const profile = await context(s);
      const page = await profile.newPage();
      await page.goto(url, { waitUntil: "domcontentloaded" });
    } else if (matches.Activate(action) || matches.Close(action)) {
      const tab = s.tabs.get(action.tab);

      if (!tab) throw Error("This tab has closed.");

      if (matches.Close(action)) await tab.page.close();
      else s.active = action.tab;
    } else if (!background(action)) {
      if ("tab" in action && action.tab !== s.active)
        throw Error("The active tab changed. Try again.");
      const tab = s.tabs.get(s.active);

      if (tab) result = await interact(tab, action, origin);
      else if (!matches.Frame(action)) throw Error("Open a browser tab first.");
    }

    return { ...result, info: await describe(s, servers) };
  }

  function handle(
    id: string,
    action: BrowserAction,
    servers: readonly string[] = [],
    token?: string,
    scope = id,
  ) {
    const s = sessions.get(id) ?? session();
    const path = createHash("sha256").update(scope).digest("hex");

    if (
      s.path &&
      s.path !== path &&
      s.context &&
      !BrowserAction.guards.Reset(action)
    )
      throw Error("Workspace changed. Reset browser first.");
    s.path = path;
    sessions.set(id, s);

    return Effect.runPromise(
      s.lock.withPermit(
        Effect.tryPromise({
          try: () => perform(s, action, servers, token),
          catch: (cause) =>
            cause instanceof Error ? cause : Error("Browser action failed."),
        }),
      ),
    );
  }

  function forgetMissing(ids: ReadonlySet<string>) {
    for (const [id, s] of sessions) {
      if (ids.has(id)) continue;
      sessions.delete(id);
      release(s);
      void Effect.runPromise(
        s.lock.withPermit(Effect.promise(() => reset(s))),
      ).catch(() => {});
    }
  }

  async function close() {
    closed = true;
    grants.clear();
    const browser = await instance?.catch(() => undefined);
    await browser?.close();
    sessions.clear();
  }

  return {
    deny(id: string) {
      const s = sessions.get(id);

      if (s) {
        s.enabled = false;
        release(s);
      }
    },
    grant,
    handle,
    close,
    forgetMissing,
    identify: (token: string) => grants.get(token),
    start: (url: string) => {
      origin = url;
    },
  };
}

export type BrowserHost = ReturnType<typeof browserHost>;
