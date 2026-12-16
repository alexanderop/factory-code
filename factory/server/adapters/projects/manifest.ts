import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import formats from "ajv-formats";
import { isMap, isScalar, isNode, LineCounter, parseDocument } from "yaml";
import factorySchema from "../../../vendor/open-factory-spec/schemas/factory.schema.json" with { type: "json" };

const supported = factorySchema.properties.schemaVersion.const;

const schemas = resolve(
  import.meta.dirname,
  "../../../vendor/open-factory-spec/schemas",
);

const ajv = new Ajv2020({ strict: false });

formats(ajv);

for (const name of readdirSync(schemas).filter((n) => n.endsWith(".json")))
  ajv.addSchema(JSON.parse(readFileSync(join(schemas, name), "utf8")), name);

export function check<T>(
  file: string,
  kind:
    | "factory"
    | "worker"
    | "runner"
    | "benchmark-suite"
    | "benchmark-task"
    | "scorer",
  source: string,
) {
  const counter = new LineCounter();

  const doc = parseDocument(source, {
    lineCounter: counter,
    uniqueKeys: true,
    prettyErrors: false,
  });

  const offset = kind === "worker" || kind === "scorer" ? 1 : 0;

  function problem(message: string, position?: number) {
    const location =
      position === undefined
        ? file
        : file + ":" + (counter.linePos(position).line + offset);

    return Error(location + " · " + message);
  }

  const syntax = doc.errors[0];

  if (syntax) throw problem(syntax.message, syntax.pos[0]);

  const data: unknown = doc.toJS({ maxAliasCount: 20 });

  if (ajv.validate<T>(kind + ".schema.json", data)) return data;

  function position(path: string[]) {
    const parent = doc.getIn(path.slice(0, -1), true);

    if (isMap(parent)) {
      const pair = parent.items.find(
        ({ key }) => isScalar(key) && key.value === path.at(-1),
      );

      if (isScalar(pair?.key)) return pair.key.range?.[0];
    }

    const node = doc.getIn(path, true);

    return isNode(node) ? node.range?.[0] : undefined;
  }

  // A newer spec can introduce fields this build doesn't recognize.
  if (kind === "factory" && isMap(doc.contents)) {
    const version = doc.get("schemaVersion");

    if (version === undefined)
      throw problem(
        `Missing schemaVersion. Add 'schemaVersion: "${supported}"' at the top level.`,
      );

    if (version !== supported) {
      const at = position(["schemaVersion"]);
      const value = String(version);

      if (!/^\d+\.\d+(?:\.\d+)?$/.test(value))
        throw problem(`Invalid schemaVersion. Use "${supported}".`, at);

      const next =
        value.localeCompare(supported, "en", { numeric: true }) > 0
          ? "Update Factory Code and reopen the project."
          : `Update the manifest to Open Factory Spec ${supported}.`;

      throw problem(
        `This project uses schemaVersion "${value}". This build supports "${supported}". ${next}`,
        at,
      );
    }
  }

  const error = ajv.errors?.[0];

  if (!error) throw problem("Invalid configuration.");

  const path = error.instancePath
    .split("/")
    .slice(1)
    .map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"));

  if (error.keyword === "additionalProperties") {
    path.push(error.params.additionalProperty);
    throw problem(
      `Unknown field ${JSON.stringify(path.join("."))}. Check the spelling and placement.`,
      position(path),
    );
  }

  if (error.keyword === "required") {
    const field = [...path, error.params.missingProperty].join(".");
    throw problem(
      `Missing required field ${JSON.stringify(field)}.`,
      position(path),
    );
  }

  throw problem(
    `${path.join(".") || "Document"} ${error.message}.`,
    position(path),
  );
}
