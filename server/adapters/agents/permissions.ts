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
    environmentId: opt,
    additionalPermissions: S.optionalKey(S.NullOr(object)),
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

const formRequest = S.is(
  S.Struct({
    mode: S.optionalKey(S.Literal("form")),
    message: S.String,
    requestedSchema: S.Struct({
      type: S.Literal("object"),
      required: S.optionalKey(S.Array(S.String)),
      properties: S.Record(
        S.String,
        S.Struct({
          type: S.Literals(["string", "number", "boolean", "integer"]),
          enum: S.optionalKey(S.Array(S.Json)),
        }),
      ),
    }),
  }),
);

function elicit(
  request: RequestPermission,
  value: S.Json | undefined,
  server: string,
  reply: (value: S.JsonObject) => void,
) {
  if (!formRequest(value)) return;
  const schema = value.requestedSchema;

  return request(
    {
      title: "MCP input · " + server,
      scope: "Form response",
      session: false,
      form: true,
      details: JSON.stringify(schema, null, 2),
      reason: value.message,
    },
    (choice, answer) => {
      if (choice !== "allow") return reply({ action: "decline" });

      const content = S.decodeUnknownSync(S.fromJsonString(object))(
        answer ?? "{}",
      );

      const types = {
        number: S.Number,
        integer: S.Int,
        boolean: S.Boolean,
        string: S.String,
      };

      if (
        schema.required?.some((key) => !Object.hasOwn(content, key)) ||
        Object.entries(content).some(([key, v]) => {
          const field = schema.properties[key];

          return (
            !Object.hasOwn(schema.properties, key) ||
            !field ||
            !S.is(types[field.type])(v) ||
            (field.enum && !field.enum.includes(v))
          );
        })
      )
        throw Error("Check required MCP fields, types and allowed values.");
      reply({ action: "accept", content });
    },
  );
}

const codexForm = S.is(
  S.Struct({ threadId: S.String, turnId: opt, serverName: S.String }),
);

const claudeForm = S.is(
  S.Struct({ subtype: S.Literal("elicitation"), mcp_server_name: S.String }),
);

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
        method === "mcpServer/elicitation/request" &&
        request &&
        thread &&
        codexForm(params) &&
        params.threadId === thread &&
        (!params.turnId || params.turnId === turn)
      ) {
        if (pending.has(id)) return true;

        const close = elicit(request, params, params.serverName, (result) => {
          if (!pending.delete(id)) throw Error("MCP request expired.");
          send({ id, result });
        });

        if (close) pending.set(id, close);
        else send({ id, result: { action: "decline" } });

        return true;
      }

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

      let commandScope = "";

      let title = "",
        details = "",
        scope = cwd ?? "";

      const access = method === "item/permissions/requestApproval";

      if (method === "item/commandExecution/requestApproval") {
        if (!command && !networkApprovalContext) return false;
        title =
          params.kind === "writeStdin" ? "Send terminal input" : "Run command";
        // Bind remembered decisions to structured inputs independently of display formatting.
        commandScope = JSON.stringify([
          params.kind,
          command,
          cwd,
          params.environmentId,
          params.additionalPermissions,
          networkApprovalContext,
        ]);
        details = [
          command,
          params.environmentId && "Environment: " + params.environmentId,
          params.additionalPermissions &&
            "Additional permissions: " +
              JSON.stringify(params.additionalPermissions, null, 2),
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
          {
            title,
            details,
            reason: params.reason ?? "",
            scope,
            session,
            commandScope,
          },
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
  if (permission && claudeForm(request))
    return elicit(permission, request, request.mcp_server_name, reply);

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
