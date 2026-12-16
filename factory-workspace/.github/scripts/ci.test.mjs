import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

const { jobs } = parse(readFileSync(".github/workflows/ci.yml", "utf8"));

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), "factory-ci-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  return dir;
}

test("only known docs and site PRs can skip application checks", (t) => {
  const cwd = workspace(t);

  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

  const commit = () => {
    git("add", ".");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@localhost",
      "commit",
      "-m",
      "fixture",
    );

    return git("rev-parse", "HEAD");
  };

  git("init", "-b", "main");
  writeFileSync(join(cwd, "package.json"), '{"version":"1.0.0"}');
  writeFileSync(join(cwd, "app.js"), "export {}");
  const base = commit();
  git("update-ref", "refs/remotes/origin/main", base);
  const output = join(cwd, ".git", "output");

  function plan(event, sha = base, tag = "") {
    writeFileSync(output, "");

    const result = spawnSync("bash", [resolve(".github/scripts/plan.sh")], {
      cwd,
      env: {
        PATH: process.env.PATH,
        GITHUB_OUTPUT: output,
        GITHUB_EVENT_NAME: event,
        GITHUB_REF_TYPE: tag ? "tag" : "branch",
        GITHUB_REF_NAME: tag || "main",
        BASE_SHA: sha,
      },
    });

    if (result.status !== 0) return result.stdout.toString();

    return readFileSync(output, "utf8").trim();
  }

  assert.equal(plan("push", base, "v1.0.0"), "full=true");
  assert.match(plan("push", base, "v1.0.1"), /match package.json/);
  assert.match(plan("push", base, "v1.0.0-rc"), /match package.json/);
  mkdirSync(join(cwd, "docs"));
  mkdirSync(join(cwd, "site"));
  writeFileSync(join(cwd, "docs", "testing.md"), "docs");
  writeFileSync(join(cwd, "site", "index.html"), "site");
  commit();
  assert.equal(plan("pull_request"), "full=false");
  assert.equal(plan("pull_request", "missing"), "full=true");
  assert.equal(plan("merge_group"), "full=true");
  assert.equal(plan("push"), "full=true");
  assert.match(plan("push", base, "v1.0.0"), /already be on main/);
  renameSync(join(cwd, "app.js"), join(cwd, "site", "app.js"));
  commit();
  assert.equal(plan("pull_request"), "full=true");
});

test("check covers every CI job and rejects unexpected skips, failures and cancellation", () => {
  const gates = Object.keys(jobs).filter(
    (name) => !["check", "release", "pages", "deploy"].includes(name),
  );

  assert.deepEqual(jobs.check.needs.toSorted(), gates.toSorted());

  const needs = Object.fromEntries(
    gates.map((job) => [job, { result: "success" }]),
  );

  function passes() {
    return (
      spawnSync("bash", ["-eo", "pipefail", "-c", jobs.check.steps[0].run], {
        env: { PATH: process.env.PATH, RESULTS: JSON.stringify(needs) },
      }).status === 0
    );
  }

  assert.equal(passes(), false);
  needs.plan.outputs = { full: "true" };
  assert.equal(passes(), true);

  for (const result of ["skipped", "failure", "cancelled"]) {
    needs.node.result = result;
    assert.equal(passes(), false);
  }

  needs.plan.outputs.full = "false";

  for (const job of ["node", "components", "build", "journeys", "desktop"])
    needs[job].result = "skipped";
  assert.equal(passes(), true);
  needs.quality.result = "skipped";
  assert.equal(passes(), false);
});

test("only a matching, unchanged, previously unreleased image reaches gh release create", (t) => {
  const cwd = workspace(t);
  const file = "Factory-Code-1.0.0-arm64.dmg";
  const digest = createHash("sha256").update("tested").digest("hex");
  writeFileSync(join(cwd, file), "tested");
  writeFileSync(join(cwd, "SHA256SUMS"), digest + "  " + file + "\n");
  writeFileSync(
    join(cwd, "gh"),
    `#!/bin/bash
case "$1 $2" in
  'api --paginate') echo "$EXISTING" ;;
  'api repos/owner/repo/commits/refs/tags/v1.0.0') echo "$TARGET" ;;
  'release create') echo "$@" ;;
  *) exit 2 ;;
esac
`,
    { mode: 0o755 },
  );

  function release(options = {}) {
    return spawnSync(
      "bash",
      ["-eo", "pipefail", "-c", jobs.release.steps.at(-1).run],
      {
        cwd,
        encoding: "utf8",
        env: {
          PATH: cwd + ":" + process.env.PATH,
          GITHUB_REPOSITORY: "owner/repo",
          GITHUB_REF: "refs/tags/v1.0.0",
          GITHUB_REF_NAME: "v1.0.0",
          GITHUB_SHA: "tested",
          DIGEST: digest,
          TARGET: "tested",
          ...options,
        },
      },
    );
  }

  const ok = release();
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(
    ok.stdout,
    /release create v1\.0\.0 Factory-Code-1\.0\.0-arm64\.dmg SHA256SUMS .*--verify-tag --draft/,
  );
  assert.notEqual(release({ TARGET: "moved" }).status, 0);
  assert.notEqual(release({ EXISTING: "v1.0.0" }).status, 0);
  assert.notEqual(release({ DIGEST: "" }).status, 0);
  writeFileSync(join(cwd, file), "changed");
  assert.notEqual(release().status, 0);
});

test("Pages contains regular files and all directly referenced local assets", () => {
  const files = readdirSync("site", { recursive: true, withFileTypes: true });

  for (const file of files)
    assert.ok(file.isDirectory() || file.isFile(), file.name);
  const html = readFileSync("site/index.html", "utf8");

  for (const [, url] of html.matchAll(/\b(?:src|href|poster)="([^"]+)"/g)) {
    if (/^(https?:|#)/.test(url)) continue;
    const path = resolve("site", url.split(/[?#]/)[0]);
    assert.ok(path.startsWith(resolve("site") + "/"), url);
    assert.ok(statSync(path).size, url);
  }
});
