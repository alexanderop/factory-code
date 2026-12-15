import { spawnSync } from "node:child_process";

// One process per journey keeps test databases, CLI fixtures and browser sessions isolated.
const journeys = [
  "firstLaunch",
  "localFactory",
  "evaluations",
  "journey",
  "pstack",
  "environments",
  "runnerInput",
  "worktree",
  "workspacePanel",
  "design",
  "aws",
  "terminals",
  "actions",
  "daily",
  "groups",
  "arrange",
  "scratch",
  "moves",
  "forks",
  "sideChats",
  "notifications",
  "browser",
  "composer",
  "drafts",
  "projectPicker",
  "activity",
  "rewind",
  "compaction",
  "streaming",
  "steering",
  "questions",
  "permissions",
  "appearance",
  "markdown",
  "pdf",
  "archive",
  "database",
  "usage",
  "context",
  "issues",
  "skills",
  "goals",
  "nativeSessions",
  "sessionTransfer",
  "handoff",
  "models",
  "diffs",
  "pulls",
  "pull-checkout",
  "pairing",
];

const args = process.argv.slice(2);
const shard = args.find((arg) => arg.startsWith("--shard="));
const selected = args.filter((arg) => arg !== shard);
const files = selected.length ? selected : journeys;

for (const file of files)
  if (!journeys.includes(file)) throw Error("Unknown journey: " + file);

const result = spawnSync(
  process.execPath,
  [
    "--test",
    "--test-reporter=spec",
    "--test-concurrency=" + (process.env.JOURNEY_WORKERS || "2"),
    ...(shard ? ["--test-" + shard.slice(2)] : []),
    ...files.map((name) => "tests/" + name + ".ts"),
  ],
  { stdio: "inherit" },
);

if (result.error) throw result.error;

process.exitCode = result.status ?? 1;
