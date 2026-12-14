const {
  app,
  Notification,
  BrowserWindow,
  dialog,
  ipcMain,
  shell,
} = require("electron");

const { isString } = require("effect/Predicate");
const path = require("node:path");
const { spawn } = require("node:child_process");

const url =
  "http://127.0.0.1:" +
  (process.env.FACTORY_CODE_PORT || process.env.FOUNDRY_PORT || 4547);

let child,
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
      ["failed", "Thread failed"],
      ["test", "Factory Code"],
    ]);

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
    ipcMain.handle("factory-code:open", async (event, id, terminal) => {
      trusted(event);
      const dir = dirs.get(id);

      if (!dir || !require("node:fs").statSync(dir).isDirectory())
        throw Error("Directory unavailable");

      if (terminal && process.platform === "darwin") {
        await require("node:util").promisify(
          require("node:child_process").execFile,
        )("/usr/bin/open", ["-a", "Terminal", dir]);
      } else {
        const error = await shell.openPath(dir);

        if (error) throw Error(error);
      }
    });

    const open = () => {
      const window = new BrowserWindow({
        width: 1450,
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
      window.loadURL(url);
    };

    child = spawn(
      process.env.npm_node_execpath || "node",
      [path.join(__dirname, "server/main.ts")],
      { cwd: __dirname, stdio: ["ignore", "pipe", "pipe", "ipc"] },
    );
    child.on("message", (list) => {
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

app.on("window-all-closed", () => app.quit());

app.on("before-quit", () => {
  quitting = true;
  child?.kill();
});
