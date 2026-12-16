const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const file = (name) => path.join(__dirname, name);
const [cmd, flag, host, url, ...args] = process.argv.slice(2);

assert.deepEqual([cmd, flag, host], ["api", "--hostname", "github.com"]);

const repo = "alexanderop/sketchcast";
const workflow = ".github/workflows/factory.yml";
const endpoint = url.replace("repos/" + repo, "");
const send = (data) => console.log(JSON.stringify(data));

if (args.length) {
  assert.deepEqual(args, ["--method", "POST", "--input", "-"]);
  const body = JSON.parse(fs.readFileSync(0, "utf8"));
  fs.appendFileSync(file("sent"), JSON.stringify({ endpoint, body }) + "\n");

  if (endpoint === "/issues") send({ number: 101 });
  else {
    assert.match(endpoint, /^\/issues\/(101|102)\/labels$/);
    assert.deepEqual(body, { labels: ["factory:go"] });
    send([{ name: "factory:go" }]);
  }
} else if (endpoint === "user") send({ login: "alexanderop" });
else if (endpoint === "")
  send({
    full_name: repo,
    default_branch: "main",
    has_issues: true,
    archived: false,
    permissions: { push: true },
    visibility: "public",
  });
else if (endpoint === "/contents/" + workflow)
  send({
    sha: "abc",
    content: fs.readFileSync(file("sketchcast/" + workflow), "base64"),
  });
else if (endpoint === "/actions/workflows/factory.yml")
  send({ state: "active" });
else if (endpoint === "/labels/factory:go") send({ name: "factory:go" });
else if (endpoint === "/issues/102")
  send({
    number: 102,
    title: "Existing issue",
    body: "Fix the problem",
    state: "open",
    labels: [],
    updated_at: "now",
  });
else if (endpoint === "/issues/101/comments?per_page=100")
  send([
    {
      id: 88,
      user: { login: "github-actions[bot]" },
      body:
        "<!-- factory-status -->\n### Factory run · Ready for review\nhttps://github.com/" +
        repo +
        "/pull/110\n[Open the run log](https://github.com/" +
        repo +
        "/actions/runs/99)",
    },
  ]);
else if (endpoint === "/issues/102/comments?per_page=100") send([]);
else if (endpoint === "/actions/runs/99")
  send({
    event: "issues",
    path: workflow,
    status: "completed",
    conclusion: "success",
  });
else assert.fail(endpoint);
