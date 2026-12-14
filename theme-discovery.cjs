const { isString } = require("effect/Predicate");
const fs = require("node:fs/promises");
const path = require("node:path");
const { parse } = require("jsonc-parser");

function locations(home) {
  const roots = [
    path.join(home, ".vscode/extensions"),
    path.join(home, ".vscode-insiders/extensions"),
  ];

  let apps;

  if (process.platform === "darwin")
    apps = ["/Applications", path.join(home, "Applications")].flatMap((dir) =>
      ["Visual Studio Code", "Visual Studio Code - Insiders"].map((name) =>
        path.join(dir, name + ".app/Contents/Resources"),
      ),
    );
  else if (process.platform === "win32")
    apps = [
      path.join(home, "AppData/Local/Programs/Microsoft VS Code/resources"),
      path.join(
        process.env.ProgramFiles || "C:/Program Files",
        "Microsoft VS Code/resources",
      ),
    ];
  else
    apps = [
      "/usr/share/code/resources",
      "/opt/visual-studio-code/resources",
      "/snap/code/current/usr/share/code/resources",
    ];

  return [...roots, ...apps.map((dir) => path.join(dir, "app/extensions"))];
}

// The renderer cannot choose roots or ask for an arbitrary file. Only traverse
// JSON files declared by a color theme contribution inside its extension.
async function discover(home, roots = locations(home)) {
  const packs = [];
  let bytes = 0;
  const seen = new Set();

  for (const root of roots) {
    const dirs = await fs
      .readdir(root, { withFileTypes: true })
      .catch(() => []);

    for (const dir of dirs.slice(0, 2000)) {
      if (!dir.isDirectory()) continue;

      if (packs.length >= 100 || bytes >= 20_000_000) return packs;

      try {
        const base = await fs.realpath(path.join(root, dir.name));
        const files = Object.create(null);
        let count = 0;

        async function read(from, name, depth = 0) {
          if (
            depth > 10 ||
            ++count > 200 ||
            !isString(name) ||
            !/[.]jsonc?$/i.test(name) ||
            path.isAbsolute(name)
          )
            return;
          const file = path.resolve(from, name);

          if (
            !file.startsWith(base + path.sep) ||
            (await fs.realpath(file)) !== file
          )
            return;
          const key = path.relative(base, file).split(path.sep).join("/");

          if (Object.hasOwn(files, key)) return;
          const stat = await fs.stat(file);

          if (
            !stat.isFile() ||
            stat.size > 1_000_000 ||
            bytes + stat.size > 20_000_000
          )
            return;
          const source = await fs.readFile(file, "utf8");
          const data = parse(source);

          if (depth === 0) return data?.contributes?.themes;

          if (!data?.colors && !data?.include && !data?.tokenColors) return;
          bytes += stat.size;
          files[key] = source;

          if (data.include)
            await read(path.dirname(file), data.include, depth + 1);
        }

        const themes = await read(base, "package.json");

        if (!Array.isArray(themes) || !themes.length || themes.length > 100)
          continue;
        const key = dir.name + "-" + JSON.stringify(themes);

        if (seen.has(key)) continue;

        for (const entry of themes)
          await read(base, entry?.path, 1).catch(() => undefined);

        if (Object.keys(files).length) {
          files["package.json"] = JSON.stringify({ contributes: { themes } });
          packs.push(files);
          seen.add(key);
        }
      } catch {
        /* Ignore incomplete installs and unrelated extensions. */
      }
    }
  }

  return packs;
}

// Send only the theme name, never the settings document.
async function preferred(home) {
  const config = process.env.XDG_CONFIG_HOME || path.join(home, ".config");
  let root = config;

  if (process.platform === "darwin")
    root = path.join(home, "Library/Application Support");

  if (process.platform === "win32")
    root = process.env.APPDATA || path.join(home, "AppData/Roaming");

  for (const name of ["Code", "Code - Insiders"]) {
    try {
      const file = path.join(root, name, "User/settings.json");

      if ((await fs.stat(file)).size > 1_000_000) continue;

      const value = parse(await fs.readFile(file, "utf8"))?.[
        "workbench.colorTheme"
      ];

      if (isString(value)) return value.slice(0, 128);
    } catch {
      /* The default profile can be absent. */
    }
  }

  return "";
}

async function installed(home) {
  const [packs, current] = await Promise.all([discover(home), preferred(home)]);

  return { packs, current };
}

module.exports = { discover, installed };
