import { afterEach, expect, it } from "vitest";
import {
  appendFileSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Exit, Scope } from "effect";
import { cloudRunner } from "../server/cloud.ts";
import { cloudStatus, inspectCloud, type Api } from "../server/github.ts";
import { openStore } from "../server/store.ts";
import { git, initExample, inspect } from "../server/workspace.ts";

const repo = "owner/example";
const workflow = ".github/workflows/factory.yml";
const yaml = `on: {issues: {types: [labeled]}}
jobs:
  line:
    if: github.event.label.name == 'factory:go' && github.repository_owner == 'owner'
`;
function fixture() {
  const writes: string[] = [];
  const data: Record<string, unknown> = {
    user: { login: "owner" },
    "": {
      full_name: repo,
      default_branch: "main",
      visibility: "public",
      has_issues: true,
      archived: false,
      permissions: { push: true },
    },
    ["/contents/" + workflow]: {
      sha: "abc",
      content: Buffer.from(yaml).toString("base64"),
    },
    "/actions/workflows/factory.yml": { state: "active" },
    "/labels/factory:go": { name: "factory:go" },
    "/issues": { number: 42 },
    "/issues/42/labels": [{ name: "factory:go" }],
    "/issues/42": {
      number: 42,
      title: "Request",
      body: null,
      state: "open",
      labels: [],
      updated_at: "now",
    },
    "/issues/42/comments?per_page=100": [],
  };
  const api: Api = async (path, body) => {
    const endpoint = path.replace("repos/" + repo, "");
    if (body) writes.push(endpoint);
    if (!(endpoint in data)) throw Error("Unexpected request " + endpoint);
    return data[endpoint];
  };
  return { api, writes, data };
}
const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()?.();
});
async function review(prompt: string, dispatch = false) {
  const home = mkdtempSync(join(tmpdir(), "factory-code-gh-"));
  const dir = initExample(home);
  mkdirSync(join(dir, ".github/workflows"), { recursive: true });
  writeFileSync(join(dir, workflow), yaml);
  const remote =
    "on: {workflow_dispatch: {inputs: {task: {type: string, required: true}}}}";
  if (dispatch) {
    appendFileSync(
      join(dir, "factory/factory.yaml"),
      "\nx-factory-code:\n  github: {workflow: build.yaml, input: task}\n",
    );
    writeFileSync(join(dir, ".github/workflows/build.yaml"), remote);
  }
  git(dir, "remote", "add", "origin", "git@github.com:" + repo + ".git");
  const store = openStore(home, []);
  const scope = Effect.runSync(Scope.make());
  cleanup.push(() => {
    Effect.runSync(Scope.close(scope, Exit.void));
    store.close();
    rmSync(home, { force: true, recursive: true });
  });
  store.put(inspect("example", dir));
  const { api, writes, data } = fixture();
  const bodies: unknown[] = [];
  if (dispatch) {
    data.user = { login: "developer" };
    data["/contents/.github/workflows/build.yaml"] = {
      sha: "abc",
      content: Buffer.from(remote).toString("base64"),
    };
    data["/actions/workflows/build.yaml"] = { state: "active" };
    data["/actions/workflows/build.yaml/dispatches"] = { workflow_run_id: 897 };
    data["/actions/runs/897"] = {
      event: "workflow_dispatch",
      path: ".github/workflows/build.yaml",
      status: "completed",
      conclusion: "success",
    };
    delete data["/labels/factory:go"];
  }
  const runner = cloudRunner(store, scope, (path, body) => {
    if (body) bodies.push(body);
    return api(path, body);
  });
  const { plan } = await runner.handle({
    _tag: "CheckCloud",
    project: "example",
    repo,
    prompt,
  });
  expect(writes).toEqual([]);
  const submit = () =>
    runner.handle({ _tag: "StartCloud", token: plan!.token });
  return { store, writes, data, submit, runner, bodies, plan };
}

it("requires the owner and an active workflow before offering confirmation", async () => {
  const { api, data, writes } = fixture();
  data.user = { login: "other" };
  await expect(inspectCloud(api, repo, "Request")).rejects.toThrow(/owner/);
  data.user = { login: "owner" };
  data["/actions/workflows/factory.yml"] = { state: "disabled_manually" };
  await expect(inspectCloud(api, repo, "Request")).rejects.toThrow(/active/);
  expect(writes).toEqual([]);
});
it("refuses a stale issue confirmation without writing", async () => {
  const { submit, writes, data } = await review("#42");
  Object.assign(data["/issues/42"] as object, { title: "Changed" });
  await expect(submit()).rejects.toThrow(/changed/);
  expect(writes).toEqual([]);
});
it("consumes a confirmation only once and can resume polling without dispatch", async () => {
  const { submit, writes, store, runner } = await review("#42");
  const result = submit();
  await expect(submit()).rejects.toThrow(/expired/);
  const { id } = await result;
  const run = store.get(id);
  expect(run.cloud?.phase).toBe("Requested");
  runner.resume(run);
  await runner.handle({ _tag: "RefreshCloud", id });
  expect(writes).toEqual(["/issues/42/labels"]);
});
it("retains a created issue if the label response fails and never retries on recovery", async () => {
  const { submit, writes, store, data, runner } = await review(
    "Request\nRun checks",
  );
  delete data["/issues/42/labels"];
  const { id } = await submit();
  const run = store.get(id);
  expect(run.cloud).toMatchObject({ issue: 42, phase: "Unconfirmed" });
  runner.resume({ ...run, cloud: { ...run.cloud!, phase: "Submitting" } });
  expect(store.get(id).status).toBe("interrupted");
  expect(writes).toEqual(["/issues", "/issues/42/labels"]);
});
it("ignores prior runs and imitation comments and binds the first new bot report", async () => {
  const { api, data } = fixture();
  const report = (id: number, login = "github-actions[bot]") => ({
    id,
    user: { login },
    body: `<!-- factory-status -->
### 🏭 Factory run · ❌ Stopped
[Open the run log](https://github.com/${repo}/actions/runs/${id})`,
  });
  const endpoint = "/issues/42/comments?per_page=100";
  data[endpoint] = [
    report(1),
    ...Array.from({ length: 99 }, (_, i) => report(i + 2, "someone")),
  ];
  data[endpoint + "&page=2"] = [report(101), report(102)];
  data["/actions/runs/101"] = {
    event: "issues",
    path: workflow,
    status: "completed",
    conclusion: "failure",
  };
  const result = await cloudStatus(api, {
    repo,
    issue: 42,
    previous: 1,
    runId: "",
    pr: "",
    phase: "Requested",
    summary: "",
  });
  expect(result).toMatchObject({ runId: "101", phase: "Blocked" });
});
it("dispatches the selected task workflow without posting an issue or requiring the owner", async () => {
  const { plan, store, submit, writes, bodies, runner } = await review(
    "#42",
    true,
  );
  expect(plan?.dispatch).toEqual({ workflow: "build.yaml", input: "task" });
  const { id } = await submit();
  expect(writes).toEqual(["/actions/workflows/build.yaml/dispatches"]);
  expect(bodies).toEqual([{ ref: "main", inputs: { task: "#42" } }]);
  await runner.handle({ _tag: "RefreshCloud", id });
  expect(store.get(id).cloud).toMatchObject({
    runId: "897",
    issue: 0,
    phase: "Completed",
  });
});
