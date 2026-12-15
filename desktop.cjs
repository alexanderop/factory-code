const {
  app,
  Notification,
  BrowserWindow,
  autoUpdater,
  dialog,
  ipcMain,
  shell,
} = require("electron");

const { isString } = require("effect/Predicate");
const path = require("node:path");
const { spawn } = require("node:child_process");

// Only launch known applications from installation directories. The renderer
// supplies a display name and a workspace ID, never a command or a path.
function installedEditors() {
  const editors = new Map();

  const apps = [
    ["VS Code", "Visual Studio Code", "code"],
    ["Cursor", "Cursor", "cursor"],
    ["Zed", "Zed", "zed"],
    ["VS Code Insiders", "Visual Studio Code - Insiders", "code-insiders"],
    ["Windsurf", "Windsurf", "windsurf"],
    ["WebStorm", "WebStorm", "webstorm"],
    ["IntelliJ IDEA", "IntelliJ IDEA", "idea"],
    ["Sublime Text", "Sublime Text", "subl"],
    ["Xcode", "Xcode", "xed"],
  ];

  for (const [label, bundle, executable] of apps) {
    const paths = [];

    if (process.platform === "darwin") {
      for (const dir of [
        "/Applications",
        path.join(app.getPath("home"), "Applications"),
      ])
        paths.push(path.join(dir, bundle + ".app"));
    }

    if (process.platform === "linux")
      for (const dir of ["/usr/bin", "/usr/local/bin", "/snap/bin"])
        paths.push(path.join(dir, executable));
    const location = paths.find((file) => require("node:fs").existsSync(file));

    if (location) editors.set(label, location);
  }

  return editors;
}

const url =
  "http://127.0.0.1:" +
  (process.env.FACTORY_CODE_PORT || process.env.FOUNDRY_PORT || 4547);

let child,
  background = false,
  quitting = false;

if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(() => {
    const dirs = new Map();

    function trusted(event) {
      if (event.senderFrame?.url !== url + "/") throw Error("Unknown origin");
    }

    ipcMain.on("factory-code:external", (event, href) => {
      if (
        event.senderFrame?.url !== url + "/" ||
        !isString(href) ||
        !URL.canParse(href)
      )
        return;
      const link = new URL(href);

      if (
        ["https:", "http:"].includes(link.protocol) &&
        !link.username &&
        !link.password
      )
        void shell.openExternal(link.href).catch(() => undefined);
    });

    const alerts = new Map();

    const headings = new Map([
      ["waiting", "Approval needed"],
      ["question", "Agent needs input"],
      ["completed", "Thread completed"],
      ["blocked", "Factory blocked"],
      ["failed", "Thread failed"],
      ["test", "Factory Code"],
    ]);

    ipcMain.handle("factory-code:themes", (event) => {
      trusted(event);

      return require("./theme-discovery.cjs").installed(
        require("node:os").homedir(),
      );
    });

    ipcMain.handle("factory-code:alerts-supported", (event) => {
      trusted(event);

      return Notification.isSupported();
    });
    ipcMain.handle("factory-code:alert", (event, id, kind, title) => {
      trusted(event);

      if (
        !headings.has(kind) ||
        !isString(title) ||
        title.length > 160 ||
        (kind === "test" ? id !== "" : !dirs.has(id))
      )
        throw Error("Invalid thread notification");
      const window = BrowserWindow.fromWebContents(event.sender);

      if (!window || !Notification.isSupported())
        throw Error("Notifications are unavailable.");
      alerts.get(id)?.close();

      const notification = new Notification({
        title: headings.get(kind),
        body: title,
        silent: true,
      });

      const release = () => {
        if (alerts.get(id) === notification) alerts.delete(id);
      };

      alerts.set(id, notification);
      notification.once("close", release);
      notification.once("failed", release);
      notification.once("click", () => {
        if (window.isDestroyed() || alerts.get(id) !== notification) return;
        release();

        if (window.isMinimized()) window.restore();
        window.show();
        window.focus();

        if (id && dirs.has(id))
          window.webContents.send("factory-code:open-alert", id);
      });
      notification.show();
    });
    ipcMain.handle("factory-code:close-alert", (event, id) => {
      trusted(event);
      const notification = alerts.get(id);
      alerts.delete(id);
      notification?.close();
    });
    ipcMain.handle("factory-code:badge", (event, count) => {
      trusted(event);

      if (Number.isSafeInteger(count) && count >= 0)
        app.setBadgeCount(Math.min(999, count));
    });

    ipcMain.handle("factory-code:external-file", async (event, target) => {
      trusted(event);

      if (
        !isString(target) ||
        !path.isAbsolute(target) ||
        target.includes("\0")
      )
        return null;

      const result = await dialog.showOpenDialog({
        title: "Open external file read-only",
        defaultPath: target,
        properties: ["openFile"],
      });

      const selected = result.filePaths[0];

      if (!selected) return null;
      const fs = require("node:fs/promises");
      const info = await fs.lstat(selected);

      if (!info.isFile() || info.size > 64 * 1024 * 1024) return null;

      return {
        name: path.basename(selected),
        bytes: await fs.readFile(selected),
      };
    });
    ipcMain.handle("factory-code:pick", async (event, folder) => {
      trusted(event);

      const result = await dialog.showOpenDialog({
        title:
          folder === true
            ? "Mention a local folder"
            : "Choose a Git repository",
        properties: ["openDirectory"],
      });

      return result.filePaths[0] ?? "";
    });
    ipcMain.handle("factory-code:editors", (event) => {
      trusted(event);

      return Array.from(installedEditors().keys());
    });
    ipcMain.handle("factory-code:open", async (event, id, terminal, editor) => {
      trusted(event);
      const dir = dirs.get(id);

      if (!dir || !require("node:fs").statSync(dir).isDirectory())
        throw Error("Directory unavailable");

      if (editor !== undefined) {
        const location = installedEditors().get(editor);

        if (!location)
          throw Error("Editor unavailable. Check your installed applications.");
        const mac = process.platform === "darwin";
        await new Promise((resolve, reject) => {
          const child = spawn(
            mac ? "/usr/bin/open" : location,
            mac ? ["-a", location, dir] : [dir],
            { stdio: "ignore", detached: !mac },
          );

          child.once("error", reject);

          if (mac)
            child.once("exit", (code) =>
              code === 0 ? resolve() : reject(Error("Cannot open editor.")),
            );
          else
            child.once("spawn", () => {
              child.unref();
              resolve();
            });
        });
      } else if (terminal && process.platform === "darwin") {
        await require("node:util").promisify(
          require("node:child_process").execFile,
        )("/usr/bin/open", ["-a", "Terminal", dir]);
      } else {
        const error = await shell.openPath(dir);

        if (error) throw Error(error);
      }
    });

    autoUpdater.on("error", (error) =>
      dialog.showErrorBox("Update failed", error.message),
    );
    autoUpdater.on(
      "update-not-available",
      () =>
        void dialog.showMessageBox({ message: "Factory Code is up to date." }),
    );
    autoUpdater.on("update-downloaded", async () => {
      const answer = await dialog.showMessageBox({
        message: "Restart to install Factory Code?",
        buttons: ["Later", "Restart"],
      });

      if (answer.response === 1) autoUpdater.quitAndInstall();
    });
    ipcMain.handle("factory-code:window", (event, kind, id) => {
      trusted(event);

      if (kind === "update") {
        const feed = process.env.FACTORY_CODE_UPDATE_URL;

        if (
          !app.isPackaged ||
          process.platform === "linux" ||
          !feed ||
          new URL(feed).protocol !== "https:"
        )
          throw Error(
            "Install a signed desktop build and configure its HTTPS update feed first.",
          );
        autoUpdater.setFeedURL({ url: feed });
        autoUpdater.checkForUpdates();

        return;
      }

      if (
        !["tab", "float"].includes(kind) ||
        !isString(id) ||
        (id && !/^[a-zA-Z0-9_-]+$/.test(id))
      )
        throw Error("Invalid desktop window.");
      const parent = BrowserWindow.fromWebContents(event.sender);
      const next = open(kind === "float", id);

      if (kind === "tab" && process.platform === "darwin")
        parent?.addTabbedWindow(next);
    });

    const open = (floating = false, id = "") => {
      const window = new BrowserWindow({
        ...(floating
          ? { alwaysOnTop: true }
          : process.platform === "darwin"
            ? { tabbingIdentifier: "factory-code" }
            : undefined),
        width: floating ? 950 : 1450,
        height: 940,
        minWidth: 850,
        minHeight: 600,
        backgroundColor: "#141518",
        title: "Factory Code",
        webPreferences: {
          preload: path.join(__dirname, "preload.cjs"),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });

      window.webContents.setWindowOpenHandler(({ url: target }) => {
        if (
          /^https:\/\/github\.com\/[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+\/(?:issues(?:\/\d+)?|pull\/\d+|actions\/(?:runs\/\d+|workflows\/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,100}\.ya?ml))$/.test(
            target,
          )
        )
          void shell.openExternal(target);

        return { action: "deny" };
      });
      window.webContents.on("will-navigate", (e) => e.preventDefault());
      window.webContents.session.setPermissionRequestHandler(
        (_wc, _perm, done) => done(false),
      );
      window.loadURL(
        url + (id ? "/#threads/" + id + (floating ? "?float=1" : "") : ""),
      );

      return window;
    };

    child = spawn(
      app.isPackaged
        ? path.join(process.resourcesPath, "node")
        : process.env.npm_node_execpath || "node",
      [path.join(__dirname, "server/main.ts")],
      { cwd: __dirname, stdio: ["ignore", "pipe", "pipe", "ipc"] },
    );
    delete process.env.FACTORY_CODE_INBOX_TOKEN;
    child.on("message", ({ dirs: list, background: keepRunning }) => {
      background = process.platform === "darwin" && keepRunning;
      dirs.clear();

      for (const [id, dir] of list) dirs.set(id, dir);
    });
    let failure = "";
    child.on("error", (err) => {
      dialog.showErrorBox("Cannot start Factory Code", err.message);
      app.quit();
    });
    child.stderr.on("data", (chunk) => {
      failure += chunk;
      process.stderr.write(chunk);
    });
    child.stdout.on("data", (chunk) => {
      if (chunk.toString().includes("Factory Code ready")) open();
    });

    function reopen() {
      if (!quitting && background && !BrowserWindow.getAllWindows().length)
        open();
    }

    app.on("activate", reopen);
    app.on("second-instance", reopen);
    child.on("exit", () => {
      if (!quitting) {
        dialog.showErrorBox(
          "Factory Code server stopped",
          failure.slice(-1500),
        );
        app.quit();
      }
    });
  });

app.on("window-all-closed", () => {
  if (!background) app.quit();
});

app.on("before-quit", () => {
  quitting = true;
  child?.kill();
});
