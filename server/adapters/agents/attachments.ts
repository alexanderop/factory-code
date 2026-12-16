import { WorkspaceOffer } from "../../../shared/activity.ts";
import { QuestionItem } from "../../../shared/questions.ts";
import type { Agent, Ask } from "../../ports.ts";
import { AgentIssue, parseIssue } from "../../../shared/issues.ts";
import { AgentPull } from "../../../shared/pulls.ts";
import { validPull, pullUrl } from "../../../shared/linkedPulls.ts";
import type { Source } from "../../domain/handoff.ts";
import { saveSources } from "./transcripts.ts";
import { previewNames } from "../browser/names.ts";
import type { Grant } from "../browser/host.ts";
import {
  writeFileSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  watch,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Schema } from "effect";
import {
  HtmlCard,
  Proposal,
  type DesignScope,
} from "../../../shared/contracts.ts";
import { checked } from "../../domain/cards.ts";

const decode = Schema.decodeUnknownSync(
  Schema.Union([
    HtmlCard,
    Proposal,
    Schema.Struct({
      questions: Schema.Array(QuestionItem),
      optional: Schema.optionalKey(Schema.Boolean),
    }),
    Schema.Struct({ offer: WorkspaceOffer }),
    Schema.Struct({ pull: AgentPull }),
    Schema.Struct({ issue: AgentIssue }),
  ]),
);

// One inbox per provider invocation. Only complete, validated cards become events.
export function attachments(
  cwd: string,
  progress: Parameters<Agent>[4],
  target: string,
  scope: DesignScope,
  browser?: Grant,
  threads: readonly Source[] = [],
  ask?: Ask,
  aws?: Grant,
  design?: import("../../../shared/design.ts").Book,
  visuals: readonly HtmlCard[] = [],
  setup = false,
) {
  const dir = mkdtempSync(join(tmpdir(), "factory-code-html-"));
  const command = process.execPath;

  try {
    if (visuals.length)
      writeFileSync(join(dir, "visuals.json"), JSON.stringify(visuals), {
        flag: "wx",
        mode: 0o600,
      });

    if (design)
      writeFileSync(
        join(dir, "design.json"),
        JSON.stringify({ ...design, review: undefined }),
        {
          flag: "wx",
          mode: 0o600,
        },
      );

    if (aws)
      writeFileSync(
        join(dir, "aws.json"),
        JSON.stringify({ url: aws.url, token: aws.token }),
        { flag: "wx", mode: 0o600 },
      );

    if (browser)
      writeFileSync(
        join(dir, "browser.json"),
        JSON.stringify({ url: browser.url, token: browser.token }),
        { flag: "wx", mode: 0o600 },
      );

    if (threads.length) saveSources(dir, threads);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }

  const args = [
    resolve(import.meta.dirname, "agent-tools.ts"),
    cwd,
    dir,
    target,
    scope,
    ...(design ? ["design"] : []),
    ...(visuals.length ? ["visuals"] : []),
    ...(browser ? ["browser"] : []),
    ...(aws ? ["aws"] : setup ? ["aws-setup"] : []),
    ...(threads.length ? ["threads"] : []),
    ...(ask ? ["questions"] : []),
  ];

  let index = 0;

  function collect() {
    while (index < 5) {
      const path = join(dir, index + ".json");

      try {
        const stat = lstatSync(path, { throwIfNoEntry: false });

        if (!stat) return;
        index++;

        if (!stat.isFile() || stat.size > 1600000)
          throw Error("Invalid attachment");
        const value = decode(JSON.parse(readFileSync(path, "utf8")));

        if ("offer" in value) {
          const { offer } = value;
          progress(
            WorkspaceOffer.guards.Project(offer)
              ? "Agent suggested adding " +
                  ("path" in offer.intent
                    ? offer.intent.path
                    : offer.intent.name)
              : WorkspaceOffer.guards.Group(offer)
                ? "Agent suggested group " + offer.name
                : "Agent requested an isolated worktree for " + offer.task,
            undefined,
            undefined,
            undefined,
            { offer },
          );
        } else if ("questions" in value) {
          let receipt;

          try {
            if (!ask)
              throw Error("Questions are unavailable for this invocation.");

            const accepted = value.optional
              ? ask(value.questions, undefined, true)
              : ask(value.questions);

            receipt = {
              ok: true,
              message: accepted.receipt,
            };
          } catch (error) {
            receipt = {
              ok: false,
              message:
                error instanceof Error ? error.message : "Questions rejected.",
            };
          }

          writeFileSync(path + ".ack.tmp", JSON.stringify(receipt), {
            flag: "wx",
            mode: 0o600,
          });
          renameSync(path + ".ack.tmp", path + ".ack");
        } else if ("issue" in value) {
          const ref = parseIssue(value.issue.url);

          if (!ref) throw Error("Invalid issue URL");
          progress(
            "Agent linked " + ref.url,
            undefined,
            undefined,
            undefined,
            undefined,
            value.issue,
          );
        } else if ("pull" in value) {
          if (!validPull(value.pull)) throw Error("Invalid PR link");
          progress(
            "Agent linked " + pullUrl(value.pull),
            undefined,
            undefined,
            value.pull,
          );
        } else if ("scope" in value) {
          if (
            value.scope !== scope ||
            Buffer.byteLength(value.source) > 262144 ||
            value.summary.length > 400
          )
            throw Error("Invalid proposal");
          progress(value.summary, undefined, value);
        } else progress(value.title, checked(value));
      } catch {
        progress("Could not load agent attachment.");

        return;
      }
    }
  }

  const watcher = watch(dir, collect);
  watcher.on("error", () => watcher.close());

  return {
    codex: [
      "-c",
      "mcp_servers.factory_code.command=" + JSON.stringify(command),
      "-c",
      "mcp_servers.factory_code.args=" + JSON.stringify(args),
      ...(ask
        ? [
            "-c",
            'mcp_servers.factory_code.tools.ask_user.approval_mode="approve"',
          ]
        : []),
    ],
    claude: [
      "--mcp-config",
      JSON.stringify({ mcpServers: { factory_code: { command, args } } }),
      "--allowedTools",
      "mcp__factory_code__add_project",
      "mcp__factory_code__request_worktree",
      "mcp__factory_code__group_thread",
      "mcp__factory_code__link_issue",
      "mcp__factory_code__link_pull_request",
      "mcp__factory_code__watch_pull_request",
      "mcp__factory_code__unwatch_pull_request",
      ...(ask ? ["mcp__factory_code__ask_user"] : []),
      ...(aws
        ? [
            "mcp__factory_code__cloudwatch_investigate",
            "mcp__factory_code__cloudwatch_read",
            "mcp__factory_code__cloudwatch_visualize",
            "mcp__factory_code__cloudwatch_report",
          ]
        : setup
          ? ["mcp__factory_code__cloudwatch_status"]
          : []),
      ...(design ? ["mcp__factory_code__design_context"] : []),
      ...(visuals.length ? ["mcp__factory_code__html_read"] : []),
      "mcp__factory_code__html_preview",
      "mcp__factory_code__html_render",
      "mcp__factory_code__factory_inspect",
      "mcp__factory_code__factory_propose",
      ...(threads.length ? ["mcp__factory_code__read_thread"] : []),
      ...(browser
        ? previewNames.map((name) => "mcp__factory_code__" + name)
        : []),
    ],
    close() {
      watcher.close();

      try {
        collect();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
