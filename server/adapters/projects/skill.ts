import { Schema } from "effect";
import { parse } from "yaml";

const isMetadata = Schema.is(
  Schema.Struct({ name: Schema.String, description: Schema.String }),
);

export function parseSkill(source: string, name: string, file: string) {
  const match = /^---\n([\s\S]*?)^---(?:\n|$)([\s\S]*)/m.exec(
    source.replaceAll("\r\n", "\n"),
  );

  if (!match || match.index !== 0) throw Error("Invalid skill: " + file);

  const metadata: unknown = parse(match[1], {
    uniqueKeys: true,
    maxAliasCount: 20,
  });

  if (!isMetadata(metadata) || metadata.name !== name)
    throw Error("Invalid skill name or description: " + file);

  return {
    summary: "Skill " + name + ": " + metadata.description,
    instructions: match[2].trim(),
  };
}
