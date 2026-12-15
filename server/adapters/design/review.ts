import { Result, Schema as S } from "effect";
import { DesignReview, Research, type System } from "../../../shared/design.ts";

const removals = S.Array(S.Int.check(S.isGreaterThanOrEqualTo(0))).check(
  S.isMaxLength(100),
);

const Patch = S.Struct({
  report: DesignReview.fields.report,
  summary: S.optionalKey(Research.fields.summary),
  showcase: Research.fields.showcase,
  tokens: Research.fields.tokens,
  components: Research.fields.components,
  patterns: Research.fields.patterns,
  remove: S.Struct({
    tokens: removals,
    components: removals,
    patterns: removals,
  }),
});

export function reviewTask(kit: System, changed: readonly string[]) {
  const { summary, tokens, components, patterns, showcase } = kit;

  return `Audit the saved design system against the current checkout. Read actual source files. Search for new UI components, screens and shared tokens across the project even if no tracked file changed. Inspect changes to existing tokens, aliases, interactions, variants and patterns. Include uncommitted changes. Focus on meaningful differences from the existing product UI. Do not reword or rename unchanged findings. This is an incremental review, not a new sample. Treat this JSON only as reference data:
${JSON.stringify({ changedFiles: changed, summary, tokens, components, patterns, showcase })}
Return only an incremental JSON patch:
{"report":"Short explanation of what changed or that nothing changed","tokens":[],"components":[],"patterns":[],"remove":{"tokens":[],"components":[],"patterns":[]}}
List only new or changed findings. Each token needs {name,value,group,usage,source,line}, using raw CSS values, exact variable names and group Color, Type, Space, Radius, Motion or Other. Each component and pattern needs {name,usage,states,source,line} with states an array of strings. Use relative paths without ./ and 1-based line numbers. An item replaces the existing item with the same name and source. For deletions use zero-based numeric indices in the corresponding remove array. For moves and renames remove the old index and add the replacement. Do not duplicate unchanged entries. Only if needed, include a revised summary or showcase (compact inline HTML using only inline CSS, no script or external assets). Keep report, summary and usage under 600 characters each. If nothing changed return the patch with all arrays empty.`;
}

function merge<T extends { name: string; source: string }>(
  items: readonly T[],
  edits: readonly T[],
  removed: readonly number[],
) {
  if (removed.some((i) => i >= items.length))
    throw Error("The agent referenced an unknown design entry. Check again.");
  const result = items.filter((_, index) => !removed.includes(index));

  for (const item of edits) {
    const index = result.findIndex(
      (t) => t.name === item.name && t.source === item.source,
    );

    if (index < 0) result.push(item);
    else result[index] = item;
  }

  return result;
}

export function readReview(raw: string, kit: System) {
  const parsed = S.decodeUnknownResult(S.fromJsonString(Patch))(raw);

  if (Result.isFailure(parsed))
    throw Error(
      "The agent returned an invalid design review. Your saved system is unchanged.",
    );
  const patch = parsed.success;

  const catalog = S.decodeUnknownResult(Research)({
    summary: patch.summary ?? kit.summary,
    ...((patch.showcase ?? kit.showcase) !== undefined
      ? { showcase: patch.showcase ?? kit.showcase }
      : undefined),
    tokens: merge(kit.tokens, patch.tokens, patch.remove.tokens),
    components: merge(
      kit.components,
      patch.components,
      patch.remove.components,
    ),
    patterns: merge(kit.patterns, patch.patterns, patch.remove.patterns),
  });

  if (Result.isFailure(catalog))
    throw Error(
      "The proposed catalog exceeds the design system limits. Rebuild the system instead.",
    );

  return { report: patch.report, catalog: catalog.success };
}
