// The web host is an independent per-user LaunchAgent. Never take over an
// existing server or change a user's login items as part of install/build.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const label = "dev.factorycode.server";
const directory = join(homedir(), "Library", "LaunchAgents");
const file = join(directory, label + ".plist");
const logs = join(homedir(), "Library", "Logs", "Factory Code");
const command = process.argv[2] ?? "status";

const xml = (text) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const port =
  process.env.FACTORY_CODE_PORT || process.env.FOUNDRY_PORT || "4547";

const home = process.env.FACTORY_CODE_HOME || process.env.FOUNDRY_HOME;
const env = { PATH: process.env.PATH, FACTORY_CODE_PORT: port };

if (home) env.FACTORY_CODE_HOME = resolve(home);

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>${xml(join(root, "server/main.ts"))}</string></array>
<key>WorkingDirectory</key><string>${xml(root)}</string>
<key>EnvironmentVariables</key><dict>${Object.entries(env)
  .map(([k, v]) => "<key>" + k + "</key><string>" + xml(v) + "</string>")
  .join("")}</dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ThrottleInterval</key><integer>15</integer>
<key>StandardOutPath</key><string>${xml(join(logs, "server.log"))}</string>
<key>StandardErrorPath</key><string>${xml(join(logs, "server.err"))}</string>
</dict></plist>`;

if (command === "plan") console.log(plist);
else {
  if (process.platform !== "darwin")
    throw Error(
      "The login service supports macOS. Run pnpm start for a foreground host.",
    );
  const domain = "gui/" + process.getuid();
  const target = domain + "/" + label;

  const launch = (...args) =>
    execFileSync("/bin/launchctl", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });

  const loaded = () => {
    try {
      return launch("print", target);
    } catch (e) {
      if (e.status === 113 || e.status === 3) return "";
      throw e;
    }
  };

  if (command === "install") {
    if (!existsSync(join(root, "dist/index.html")))
      throw Error("Run pnpm build first.");

    if (loaded() || existsSync(file))
      throw Error("Already installed. Uninstall the existing service first.");
    mkdirSync(directory, { recursive: true });
    mkdirSync(logs, { recursive: true, mode: 0o700 });
    writeFileSync(file, plist, { flag: "wx", mode: 0o600 });

    try {
      launch("bootstrap", domain, file);
    } catch (error) {
      unlinkSync(file);
      throw error;
    }

    console.log(
      "LaunchAgent registered. Open http://127.0.0.1:" +
        port +
        " and check " +
        logs,
    );
  } else if (command === "status") {
    console.log(
      loaded().match(/state = [^\n]+/)?.[0] ??
        (existsSync(file) ? "Installed, unloaded" : "Not installed"),
      logs,
    );
  } else if (command === "restart" || command === "uninstall") {
    if (
      !readFileSync(file, "utf8").includes(
        "<string>" + xml(join(root, "server/main.ts")) + "</string>",
      )
    )
      throw Error("This service belongs to another checkout.");

    if (loaded()) launch("bootout", target);

    if (command === "restart") launch("bootstrap", domain, file);
    else unlinkSync(file);
  } else throw Error("Use plan, install, status, restart or uninstall.");
}
