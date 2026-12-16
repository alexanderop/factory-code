import { readFileSync, realpathSync, statSync } from "node:fs";
import { extname, join, sep } from "node:path";
import type { Project } from "../../../shared/contracts.ts";

const types = new Map([
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".ico", "image/x-icon"],
  [".webp", "image/webp"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".gif", "image/gif"],
  [".avif", "image/avif"],
]);

// Checked in order. The first usable file wins.
const locations = [
  "favicon.svg",
  "favicon.ico",
  "favicon.png",
  "public/favicon.svg",
  "public/favicon.ico",
  "public/favicon.png",
  "app/favicon.ico",
  "app/favicon.png",
  "app/icon.svg",
  "app/icon.png",
  "app/icon.ico",
  "src/favicon.ico",
  "src/favicon.svg",
  "src/app/favicon.ico",
  "src/app/icon.svg",
  "src/app/icon.png",
  "assets/icon.svg",
  "assets/icon.png",
  "assets/logo.svg",
  "assets/logo.png",
  ".idea/icon.svg",
];

const pages = [
  "index.html",
  "public/index.html",
  "src/index.html",
  "app/root.tsx",
  "src/root.tsx",
  "app/routes/__root.tsx",
  "src/routes/__root.tsx",
];

const maxBytes = 2 * 1024 * 1024;
const lifetime = 30000;

interface ProjectIcon {
  file: string;
  type: string;
  version: string;
}

// Covers <link rel="icon" href="…"> and { rel: "icon", href: "…" }.
export function declaredIcon(source: string) {
  for (const part of source.match(/<link\b[^>]*>|\{[^{}]*\}/gi) ?? []) {
    if (!/\brel\s*[=:]\s*["'](?:shortcut )?icon["']/i.test(part)) continue;
    const href = /\bhref\s*[=:]\s*["']([^"'?#]+)/i.exec(part)?.[1];

    if (href) return href;
  }
}

// Repository content chooses these paths, so links must not leave the project.
function regularFile(root: string, path: string) {
  try {
    const file = realpathSync(join(root, path));

    if (!file.startsWith(root + sep)) return;
    const stats = statSync(file);

    if (stats.isFile() && stats.size > 0 && stats.size <= maxBytes)
      return { file, version: Math.round(stats.mtimeMs) + "-" + stats.size };
  } catch {
    /* Most projects have only one of these files. */
  }
}

export function findProjectIcon(path: string): ProjectIcon | undefined {
  let root: string;

  try {
    root = realpathSync(path);
  } catch {
    return;
  }

  const image = (candidate: string) => {
    const found = regularFile(root, candidate);
    const type = found && types.get(extname(found.file).toLowerCase());

    return type ? { ...found, type } : undefined;
  };

  for (const candidate of locations) {
    const icon = image(candidate);

    if (icon) return icon;
  }

  for (const page of pages) {
    const source = regularFile(root, page);

    const href =
      source && declaredIcon(readFileSync(source.file, "utf8"))?.trim();

    if (!href) continue;
    const icon = image(join("public", href)) ?? image(href);

    if (icon) return icon;
  }
}

export function projectIcons(now = Date.now) {
  const found = new Map<
    string,
    { icon: ProjectIcon | undefined; expires: number }
  >();

  function find(path: string) {
    const saved = found.get(path);

    if (saved && saved.expires > now()) return saved.icon;
    const icon = findProjectIcon(path);
    found.set(path, { icon, expires: now() + lifetime });

    return icon;
  }

  return {
    find,
    withImages: (projects: readonly Project[]): Project[] =>
      projects.map((p) => {
        const icon = find(p.path);

        return icon
          ? {
              ...p,
              image:
                "/api/project-icon/" +
                encodeURIComponent(p.id) +
                "?v=" +
                icon.version,
            }
          : p;
      }),
  };
}
