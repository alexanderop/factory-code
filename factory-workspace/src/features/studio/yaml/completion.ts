import { Predicate } from "effect";
import {
  snippetCompletion,
  type Completion,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { isScalar, isSeq, stringify, type Scalar, type YAMLMap } from "yaml";
import type { Schema } from "./schema.ts";
import {
  fieldHelp,
  visitFactory,
  parseSource,
  type Context,
} from "./tokens.ts";

export type WorkerChoice = { id: string; role: string };

const marker = "__studio_cursor__";

// Give the parser a complete token even when the line is only an indent or a
// half-written key. Only an exact scalar at this offset can match the probe.
// Comments, block text and the middle of prose never become completion sites.
function cursorAt(text: string, pos: number, explicit: boolean) {
  const line = text.slice(text.lastIndexOf("\n", pos - 1) + 1, pos);
  const prefix = line.match(/[\w.-]*$/)![0];
  const from = pos - prefix.length;
  const to = pos + text.slice(pos).match(/^[\w.-]*/)![0].length;
  const quote = text[from - 1]?.match(/['"]/)?.[0] ?? "";
  const start = from - quote.length;
  const closed = quote !== "" && text[to] === quote;
  const stop = to + Number(closed);
  const before = line.slice(0, line.length - prefix.length - quote.length);
  const after = text.slice(stop).split("\n", 1)[0];
  const colon = /^\s*:/.test(after);
  const key = /^\s*(?:-\s+)?$/.test(before) || /[{,]\s*$/.test(before);
  const needsSpace = before.endsWith(":");

  if (!key && !/(?:\[|:)\s*$/.test(before)) return;

  if (
    !explicit &&
    !prefix &&
    ((key && !before.endsWith("- ")) || needsSpace || from !== to)
  )
    return;

  const probe =
    text.slice(0, start) +
    (needsSpace ? " " : "") +
    marker +
    (key && !colon ? ": " : "") +
    text.slice(stop);

  return {
    from,
    to,
    probe,
    quote,
    colon,
    closed,
    needsSpace,
    block: !colon && !quote && !after.trim() && /^\s*$/.test(before),
    matches: (node: Scalar) =>
      node.value === marker && node.range?.[0] === start + Number(needsSpace),
  };
}

type Cursor = NonNullable<ReturnType<typeof cursorAt>>;

function excluded(ctx: Context, map: YAMLMap, name: string) {
  if (map.has(name)) return true;

  if (ctx.field === "workerDefaults") {
    if (name === "harness" && map.has("model")) return true;

    if (name === "model" && map.has("harness")) return true;
  }

  if (ctx.role === "blueprintStage") {
    if (name === "prompt" && (map.has("start") || map.has("stages")))
      return true;

    if (name === "start" || name === "stages") return true;
  }

  if (ctx.role === "mcpServerEntry") {
    const local = ["command", "args", "env"];
    const remote = ["url", "headers"];

    return (local.includes(name) ? remote : local).some((key) => map.has(key));
  }

  return (
    ctx.role === "harnessAuth" &&
    name === "secretName" &&
    map.get("source") === "environment"
  );
}

const gate =
  "#{1:approval}:\n\tprompt: #{2:Ready to ship?}\n\toutputs: #{3:Approve or request changes.}";

function templates(workers: readonly WorkerChoice[]) {
  const foreman = workers.find((w) => w.role === "foreman") ?? {
    id: "foreman",
  };

  const worker = workers.find((w) => w.role !== "foreman") ?? foreman;

  // Escape braces in user-defined IDs for CodeMirror's snippet parser.
  const id = (name: string) =>
    stringify(name, { lineWidth: 0, blockQuote: false })
      .trimEnd()
      .replace(/[{}]/g, "\\$&");

  const stage =
    "#{1:build}:\n\tworker: " +
    id(worker.id) +
    "\n\tprompt: #{2:Implement the request.}\n\tto: end";

  const blueprint =
    "blueprint:\n\tworker: " +
    id(foreman.id) +
    "\n\tstart:\n\t\tto: #{1:build}\n\tstages:\n\t\t" +
    stage.replaceAll("\n", "\n\t\t");

  const factory =
    'schemaVersion: "0.2.0"\nname: #{1:My factory}\nrepositories: []\nworkerDefaults:\n\tharness:\n\t\ttype: codex\n\t\tmodel: ""\n' +
    blueprint.replaceAll("#{2:", "#{3:").replaceAll("#{1:", "#{2:");

  return { stage, blueprint, factory };
}

function freshName(base: string, names: { has(name: string): boolean }) {
  let name = base;

  for (let n = 2; names.has(name); n++) name = base + "-" + n;

  return name;
}

const fieldBoost = new Map([
  ["Required", 9],
  ["Conditional", 4],
]);

function fields(
  cursor: Cursor,
  map: YAMLMap,
  parent: Schema,
  ctx: Context,
  workers: readonly WorkerChoice[],
): Completion[] {
  const { stage, blueprint, factory } = templates(workers);
  const options: Completion[] = [];
  const block = cursor.block && !map.flow;

  if (block && !ctx.path && map.items.length === 1)
    options.push(
      snippetCompletion(factory, {
        label: "factory",
        type: "snippet",
        detail: "Starter YAML",
        info: "Insert a minimal factory. Use Tab to edit the name, first stage and prompt.",
        boost: 12,
      }),
    );

  if (block && ctx.role === "blueprintStages")
    options.push(
      snippetCompletion(stage.replace("build", freshName("build", map)), {
        label: "stage",
        type: "snippet",
        detail: "New stage",
      }),
    );

  if (block && ctx.field === "gates" && parent.additionalProperties)
    options.push(
      snippetCompletion(gate.replace("approval", freshName("approval", map)), {
        label: "gate",
        type: "snippet",
        detail: "Approval gate",
      }),
    );

  const names = Object.keys(parent.properties ?? {});

  for (const label of names) {
    if (excluded(ctx, map, label)) continue;

    const { schema, help } = fieldHelp(
      ctx,
      parent,
      label,
      ctx.path ? ctx.path + "." + label : label,
    );

    const option = {
      label,
      type: "property",
      detail: help.status,
      info: [help.description, help.detail].filter(Boolean).join(" "),
      boost: fieldBoost.get(help.status) ?? 0,
    };

    if (block && label === "blueprint")
      options.push(
        snippetCompletion(blueprint, {
          ...option,
          type: "snippet",
          detail: "Workflow",
          info: option.info + " Tab through the stage name and prompt.",
        }),
      );
    else if (block && label === "gates")
      options.push(
        snippetCompletion("gates:\n\t" + gate.replaceAll("\n", "\n\t"), {
          ...option,
          type: "snippet",
          detail: "Approval gate",
        }),
      );
    else if (block && (schema.type === "object" || schema.type === "array"))
      options.push(
        snippetCompletion(
          label + ":\n\t" + (schema.type === "array" ? "- " : "") + "#{0}",
          option,
        ),
      );
    else
      options.push({
        ...option,
        apply:
          label +
          (cursor.closed ? "" : cursor.quote) +
          (cursor.colon || cursor.closed ? "" : ": "),
      });
  }

  return options;
}

type Source = ReturnType<typeof parseSource>;

function values(
  cursor: Cursor,
  source: Source,
  schema: Schema,
  ctx: Context,
  workers: readonly WorkerChoice[],
): Completion[] {
  const { doc } = source;
  const options = new Map<string, Completion>();

  function add(
    value: string | null | boolean,
    detail: string,
    type = "constant",
  ) {
    if (ctx.field === "worker" && ctx.owners.includes(String(value))) return;

    if (value === marker || (cursor.quote && !Predicate.isString(value)))
      return;
    const label = String(value);

    if (!label || label.includes("\n") || options.has(label)) return;

    const rendered = cursor.quote
      ? (cursor.quote === "'"
          ? label.replaceAll("'", "''")
          : JSON.stringify(label).slice(1, -1)) +
        (cursor.closed ? "" : cursor.quote)
      : Predicate.isString(value) &&
          (ctx.path === "schemaVersion" || /[,[\]{}]/.test(value))
        ? JSON.stringify(value)
        : stringify(value, { lineWidth: 0, blockQuote: false }).trimEnd();

    options.set(label, {
      label,
      type,
      detail,
      apply: (cursor.needsSpace ? " " : "") + rendered,
    });
  }

  const field = ctx.field;
  const forges = doc.get("codeForges", true);

  if (ctx.path === "schemaVersion") {
    add("0.2.0", "Open Factory");
  } else if (field === "format" && ctx.path.includes("hooks[")) {
    add("factory-code", "Worker edit rules");
  } else if (field === "to" || field === "stage") {
    for (const [name, target] of ctx.scope) {
      if (!["start", "foreman", "end"].includes(name) && !name.includes("/"))
        add(name, "Line " + target.line, "reference");
    }

    if (!ctx.entry) add("end", "Finish scope", "keyword");
  } else if (field === "worker") {
    for (const worker of workers) {
      if (ctx.path === "blueprint.worker" && worker.role !== "foreman")
        continue;
      add(worker.id, worker.role, "variable");
    }
  } else if (ctx.role === "secretName" && !ctx.path.startsWith("secrets[")) {
    const secrets = doc.get("secrets", true);

    if (isSeq(secrets))
      for (const item of secrets.items)
        if (isScalar(item) && Predicate.isString(item.value))
          add(item.value, "Secret name", "variable");
  } else if (field === "codeForge" && isSeq(forges)) {
    for (const item of forges.items)
      if (isScalar(item) && Predicate.isString(item.value))
        add(item.value, "Configured");

    if (!options.size)
      for (const name of schema.examples ?? []) add(name, "Example");
  } else {
    for (const value of schema.enum ?? []) add(value, "Allowed");

    for (const value of schema.examples ?? []) add(value, "Example");

    if (schema.type === "boolean") {
      add(true, "Boolean");
      add(false, "Boolean");
    }
  }

  if (
    Array.isArray(schema.type) &&
    schema.type.includes("null") &&
    !["description", "displayName"].includes(field)
  )
    add(null, "Null");

  return [...options.values()];
}

export function completeYaml(
  text: string,
  pos: number,
  explicit: boolean,
  workers: readonly WorkerChoice[] = [],
): CompletionResult | null {
  const cursor = cursorAt(text, pos, explicit);

  if (!cursor) return null;

  try {
    const source = parseSource(cursor.probe);
    let suggest: () => Completion[] = () => [];
    visitFactory(source, {
      key(key, map, schema, ctx) {
        if (!cursor.matches(key) || ctx.extension) return;
        // A list item such as "- git" looks like a potential key until
        // the schema tells us whether the list holds strings or mappings.
        suggest =
          schema.type === "string"
            ? () => values(cursor, source, schema, ctx, workers)
            : () => fields(cursor, map, schema, ctx, workers);
      },
      value(node, schema, ctx) {
        if (!schema.type && !schema.oneOf) return;

        if (cursor.matches(node))
          suggest = () => values(cursor, source, schema, ctx, workers);
      },
    });
    // Resolve against the whole draft, including stages after the cursor.
    const options = suggest();

    return options.length
      ? { from: cursor.from, to: cursor.to, options, validFor: /^[\w.-]*$/ }
      : null;
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}
