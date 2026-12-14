import { Schema as S } from "effect";
import type {
  PermissionChoice,
  PermissionMode,
} from "../../../shared/permissions.ts";
import type { RequestPermission } from "../../ports.ts";

export const claudeModes: Record<PermissionMode, string> = {
  standard: "acceptEdits",
  supervised: "default",
  edits: "acceptEdits",
  auto: "auto",
  full: "bypassPermissions",
};

export function codexPolicy(
  mode: PermissionMode,
  sandbox: "read-only" | "workspace-write",
): S.JsonObject {
  if (mode === "standard") return { approvalPolicy: "never", sandbox };

  if (mode === "full")
    return {
      approvalPolicy: "never",
      approvalsReviewer: "user",
      sandbox: "danger-full-access",
    };

  return {
    approvalPolicy: mode === "supervised" ? "untrusted" : "on-request",
    sandbox: mode === "supervised" ? "read-only" : "workspace-write",
    approvalsReviewer: mode === "auto" ? "auto_review" : "user",
  };
}

const policyReply = S.is(
  S.Struct({
    approvalPolicy: S.String,
    approvalsReviewer: S.String,
    sandbox: S.Struct({ type: S.String }),
  }),
);

export function matchesPolicy(
  mode: PermissionMode,
  result: S.Json | undefined,
) {
  if (mode === "standard") return true;

  if (!policyReply(result)) return false;
  const expected = codexPolicy(mode, "workspace-write");

  const type = {
    supervised: "readOnly",
    edits: "workspaceWrite",
    auto: "workspaceWrite",
    full: "dangerFullAccess",
  }[mode];

  return (
    result.sandbox.type === type &&
    result.approvalPolicy === expected.approvalPolicy &&
    result.approvalsReviewer === expected.approvalsReviewer
  );
}

const opt = S.optionalKey(S.NullOr(S.String));
const object = S.Record(S.String, S.Json);

const approval = S.is(
  S.Struct({
    threadId: S.String,
    turnId: S.String,
    itemId: S.String,
    reason: opt,
    command: opt,
    cwd: opt,
    kind: opt,
    grantRoot: opt,
    networkApprovalContext: S.optionalKey(S.NullOr(object)),
    permissions: S.optionalKey(object),
    availableDecisions: S.optionalKey(S.NullOr(S.Array(S.Json))),
  }),
);

const resolved = S.is(S.Struct({ requestId: S.Union([S.String, S.Int]) }));
const update = S.is(S.Struct({ itemId: S.String, changes: S.Array(S.Json) }));

const change = S.is(
  S.Struct({
    path: S.String,
    kind: S.Struct({ type: S.String, move_path: opt, movePath: opt }),
    diff: S.String,
  }),
);

function describeChange(value: S.Json) {
  if (!change(value)) return JSON.stringify(value, null, 2);
  const target = value.kind.move_path ?? value.kind.movePath;

  return (
    value.kind.type +
    " " +
    value.path +
    (target ? " → " + target : "") +
    "\n" +
    value.diff
  );
}

const choices: Record<PermissionChoice, string> = {
  allow: "accept",
  session: "acceptForSession",
  deny: "decline",
};

export function codexApprovals(
  request: RequestPermission | undefined,
  send: (value: S.JsonObject) => void,
) {
  const pending = new Map<string | number, () => void>();
  const patches = new Map<string, string>();

  return {
    changes(id: string, changes: readonly S.Json[]) {
      if (!request) return;
      const diff = changes.map(describeChange).join("\n\n");

      if (diff.length > 128 * 1024) {
        patches.delete(id);

        return;
      }

      if (patches.size >= 12) patches.delete(patches.keys().next().value ?? "");
      patches.set(id, diff);
    },
    observe(method: string, params: S.Json | undefined) {
      if (method === "item/fileChange/patchUpdated" && update(params))
        this.changes(params.itemId, params.changes);

      if (method !== "serverRequest/resolved" || !resolved(params)) return;
      pending.get(params.requestId)?.();
      pending.delete(params.requestId);
    },
    handle(
      id: string | number,
      method: string,
      params: S.Json | undefined,
      thread: string,
      turn: string,
    ) {
      if (
        !request ||
        !thread ||
        !turn ||
        !approval(params) ||
        params.threadId !== thread ||
        params.turnId !== turn ||
        !params.itemId
      )
        return false;

      if (pending.has(id)) return true;

      const {
        itemId,
        command,
        cwd,
        permissions,
        networkApprovalContext,
        availableDecisions,
        grantRoot,
      } = params;

      let title = "",
        details = "",
        scope = cwd ?? "";

      const access = method === "item/permissions/requestApproval";

      if (method === "item/commandExecution/requestApproval") {
        if (!command && !networkApprovalContext) return false;
        title =
          params.kind === "writeStdin" ? "Send terminal input" : "Run command";
        details = [
          command,
          networkApprovalContext &&
            JSON.stringify(networkApprovalContext, null, 2),
        ]
          .filter(Boolean)
          .join("\n");
      } else if (method === "item/fileChange/requestApproval") {
        title = "Change files";
        details = patches.get(itemId) ?? "";

        if (grantRoot)
          scope = "Requested write access for this session · " + grantRoot;

        if (!details && !grantRoot) return false;
      } else if (access && permissions) {
        title = "Grant additional access";
        details = JSON.stringify(permissions, null, 2);
        scope = "For this turn · " + scope;
      } else return false;

      const session =
        !access && (availableDecisions?.includes("acceptForSession") ?? true);

      if (availableDecisions && !availableDecisions.includes("accept"))
        return false;

      try {
        const close = request(
          { title, details, reason: params.reason ?? "", scope, session },
          (choice) => {
            if (!pending.delete(id))
              throw Error("Codex cancelled this request.");

            if (access) {
              const granted =
                choice === "deny"
                  ? {}
                  : Object.fromEntries(
                      Object.entries(permissions ?? {}).filter(
                        ([, v]) => v !== null,
                      ),
                    );

              send({ id, result: { permissions: granted, scope: "turn" } });
            } else send({ id, result: { decision: choices[choice] } });
          },
        );

        pending.set(id, close);

        return true;
      } catch {
        return false;
      }
    },
  };
}

const tool = S.is(
  S.Struct({
    subtype: S.Literal("can_use_tool"),
    tool_name: S.String,
    input: object,
    description: opt,
    blocked_path: opt,
    agent_id: opt,
  }),
);

export function claudeApproval(
  permission: RequestPermission | undefined,
  request: S.Json | undefined,
  reply: (result: S.JsonObject) => void,
) {
  if (
    !permission ||
    !tool(request) ||
    !request.tool_name ||
    request.tool_name === "AskUserQuestion"
  )
    return;

  return permission(
    {
      title: request.tool_name,
      details: JSON.stringify(request.input, null, 2),
      reason: request.description ?? "",
      scope: [
        request.agent_id && "Agent " + request.agent_id,
        request.blocked_path,
      ]
        .filter(Boolean)
        .join(" · "),
      session: false,
    },
    (choice) =>
      reply(
        choice === "allow"
          ? { behavior: "allow", updatedInput: request.input }
          : { behavior: "deny", message: "Permission denied by user." },
      ),
  );
}
