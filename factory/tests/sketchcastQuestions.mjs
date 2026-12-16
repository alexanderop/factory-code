// A disposable runner uses the same blocking outcome as a real agent. Once
// both stages have answers the fixture falls through to Sketchcast's fake line.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[process.argv.indexOf("--dir") + 1];
const request = readFileSync(join(dir, "request.md"), "utf8");

if (
  request.startsWith("Can we add language support") &&
  !request.includes("Keep English as default")
) {
  const review = request.includes("## Answers from the owner");
  const title = review ? "Review" : "Intake";

  const problems = review
    ? [
        {
          title: "Which language is the default?",
          detail: "Choose an initial language.",
        },
      ]
    : [
        {
          title: "Where should Brazilian Portuguese work?",
          detail:
            "Pick one or more:\n1. Narration: speak Portuguese.\n2. Editor: translate menus.\n3. CLI: translate commands.\nI suggest 1 alone first, so you can create a video.",
        },
        {
          title: "How is the language chosen?",
          detail:
            "1. Choose per video (I suggest this, so videos can differ), or globally?\n2. Is a Portuguese accent enough?",
        },
        {
          title: "How should the editor switch languages?",
          detail:
            "1. A language switch.\n2. Browser settings.\nI suggest 1. Skip this question if you did not pick the editor.",
        },
      ];

  const stations = review
    ? [
        { key: "intake", title: "Intake", status: "done" },
        { key: "review", title, status: "failed" },
      ]
    : [{ key: "intake", title, status: "failed" }];

  mkdirSync(join(dir, "out"));
  writeFileSync(
    join(dir, "out/state.json"),
    JSON.stringify({
      stations,
      playbook: review ? { name: "feature" } : undefined,
      blocked: { reason: title + " needs you.", problems },
    }),
  );
  process.exit(1);
}
