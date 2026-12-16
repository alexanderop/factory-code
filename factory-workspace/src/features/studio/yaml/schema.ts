import common from "../../../../vendor/open-factory-spec/schemas/common.schema.json";
import factory from "../../../../vendor/open-factory-spec/schemas/factory.schema.json";

// Factory Code extensions augment editor help without changing the vendored spec.
export const rootSchema: Schema = {
  ...factory,
  properties: {
    ...factory.properties,
    "x-factory-code": {
      type: "object",
      description:
        "Factory Code run environments and optional GitHub workflow dispatch.",
      properties: {
        localRunner: {
          type: "string",
          enum: ["sketchcast"],
          description:
            "Use Sketchcast’s local blueprint routes after explicit project trust.",
        },
        environments: {
          type: "object",
          description:
            "Select which connected environments may run this project.",
          properties: {
            allow: {
              type: "array",
              items: { type: "string" },
              description:
                "Allowed names, such as local, github or Studio Mac. A direct local agent remains available.",
            },
            recommend: {
              type: "string",
              examples: ["local", "github"],
              description:
                "Highlight this environment in the picker. Local remains the default.",
            },
          },
        },
        github: {
          type: "object",
          required: ["workflow", "input"],
          description:
            "Run a published GitHub Actions workflow with a task input.",
          properties: {
            workflow: {
              type: "string",
              description:
                "Workflow filename under .github/workflows, such as factory.yml.",
            },
            input: {
              type: "string",
              description:
                "Name of the workflow_dispatch string input for the request.",
            },
          },
        },
      },
    },
  },
};

// Only the structural keywords used by factory.yaml are needed here. Ajv remains
// responsible for validation, including conditionals and cross-field constraints.
export type Schema = {
  $ref?: string;
  type?: string | string[];
  description?: string;
  examples?: string[];
  default?: boolean | string;
  const?: string;
  enum?: (string | null)[];
  required?: string[];
  properties?: Record<string, Schema>;
  additionalProperties?: boolean | Schema;
  patternProperties?: Record<string, Schema>;
  items?: Schema;
  oneOf?: Schema[];
  minItems?: number;
  uniqueItems?: boolean;
};

const definitions = new Map<string, Schema>(
  Object.entries({
    ...factory.$defs,
    ...common.$defs,
  }),
);

const harness = common.$defs.harnessCommon;

// harnessDefault refines the shared harness with an allOf. Its model and type
// are mandatory and have different null semantics from worker overrides.
definitions.set("harnessDefault", {
  ...harness,
  description: common.$defs.harnessDefault.description,
  required: common.$defs.harnessDefault.allOf.flatMap(
    (rule) => rule.required ?? [],
  ),
  properties: {
    ...harness.properties,
    type: {
      type: "string",
      examples: ["codex", "claude-code"],
      description: "Identifier of the agent harness used to run workers.",
    },
    model: {
      type: "string",
      description:
        "Model used by this harness. An empty string selects the environment default where supported.",
    },
    reasoningLevel: {
      type: ["string", "null"],
      description:
        "Reasoning effort supported by the selected harness and model.",
    },
  },
});

export const refName = (schema: Schema) => schema.$ref?.split("/").at(-1);

export function resolve(schema: Schema): Schema {
  if (schema.$ref === "#/$defs/requiredRepos/items")
    return { ...common.$defs.requiredRepos.items, ...schema };
  const name = refName(schema);

  if (!name) return schema;
  const definition = definitions.get(name);

  if (!definition) throw Error("Missing schema definition: " + name);
  const target = resolve(definition);

  return { ...target, ...schema };
}

export function describeType(schema: Schema): string {
  if (!schema.type && schema.oneOf)
    return schema.oneOf
      .map((branch) => describeType(resolve(branch)))
      .join(" | ");

  return Array.isArray(schema.type)
    ? schema.type.join(" | ")
    : (schema.type ?? "any");
}

export function constraint(schema: Schema) {
  if (schema.const) return "Must be " + JSON.stringify(schema.const);

  if (schema.enum) return "Allowed values · " + schema.enum.join(", ");

  if (schema.default !== undefined)
    return "Default · " + String(schema.default);

  if (schema.examples) return "Examples · " + schema.examples.join(", ");

  if (schema.required?.length)
    return "Required fields · " + schema.required.join(", ");

  if (schema.uniqueItems) return "Entries must be unique.";

  if (schema.minItems) return "At least one entry is required.";
}

export function variant(schema: Schema, kind: string) {
  return (
    schema.oneOf?.map(resolve).find((option) => option.type === kind) ?? schema
  );
}

export const supplemental = new Map(
  Object.entries({
    "scorerDefaults.model":
      "Model used by scorers. Scorers have their own model defaults, independent of workers.",
    "cloudProviders.aws.roleArn":
      "Amazon Resource Name of the AWS role a worker run can assume.",
    "cloudProviders.gcp.serviceAccountEmail":
      "Email address of the Google service account to impersonate.",
    "cloudProviders.gcp.workloadIdentityFederationPoolId":
      "ID of the Google Cloud workload identity pool used for federation.",
    "cloudProviders.gcp.workloadIdentityFederationProviderId":
      "ID of the identity provider in the configured workload identity pool.",
    "cloudProviders.gcp": "Google Cloud identity settings for worker runs.",
    "cloudProviders.aws": "AWS identity settings for worker runs.",
  }),
);
