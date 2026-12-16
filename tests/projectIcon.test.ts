import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  declaredIcon,
  findProjectIcon,
  projectIcons,
} from "../server/adapters/projects/icon.ts";

let home = "";
let root = "";

const write = (path: string, text = "<svg/>") => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

const found = () => findProjectIcon(root)?.file.slice(root.length + 1);

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "factory-icon-")));
  root = join(home, "project");
  mkdirSync(root);
});

afterEach(() => rmSync(home, { recursive: true }));

it("prefers common icon files over one declared in a page", () => {
  expect(found()).toBeUndefined();
  write("index.html", '<link rel="icon" href="/art/5.webp?v=2" />');
  expect(found()).toBeUndefined();
  write("public/art/5.webp");
  expect(found()).toBe("public/art/5.webp");
  write("assets/logo.png");
  expect(found()).toBe("assets/logo.png");
  write("favicon.svg");
  expect(findProjectIcon(root)).toMatchObject({ type: "image/svg+xml" });
  expect(found()).toBe("favicon.svg");
});

it("reads link tags and route metadata in any attribute order", () => {
  expect(
    declaredIcon(
      '<link rel="preload" href="/a.png"><link href="/b.png" rel="shortcut icon">',
    ),
  ).toBe("/b.png");
  expect(
    declaredIcon(
      'links: [{ rel: "stylesheet", href: css }, { rel: "icon", href: "/c.svg" }]',
    ),
  ).toBe("/c.svg");
  expect(declaredIcon('<link rel="apple-touch-icon" href="/d.png">')).toBe(
    undefined,
  );
});

it("never serves files outside the project or files that are not images", () => {
  writeFileSync(join(home, "outside.svg"), "<svg/>");
  symlinkSync(join(home, "outside.svg"), join(root, "favicon.svg"));
  expect(found()).toBeUndefined();

  for (const href of ["../outside.svg", "/../../outside.svg", "/.env"]) {
    write(".env", "SECRET=1");
    write("index.html", `<link rel="icon" href="${href}">`);
    expect(found()).toBeUndefined();
  }

  write("favicon.png", "");
  expect(found()).toBeUndefined();
  expect(findProjectIcon(join(home, "missing"))).toBeUndefined();
});

it("notices a new icon once the saved answer expires", () => {
  let time = 0;
  const icons = projectIcons(() => time);
  expect(icons.find(root)).toBeUndefined();
  write("favicon.svg");
  expect(icons.find(root)).toBeUndefined();
  time = 30000;
  expect(icons.find(root)?.file).toBe(join(root, "favicon.svg"));
});
