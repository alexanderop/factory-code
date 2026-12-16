import { validQuestions, type QuestionItem } from "../../shared/questions.ts";

export interface StageProblem {
  readonly title: string;
  readonly detail: string;
  readonly where?: string;
}

// Sketchcast writes prose. Only turn an explicit, consecutive numbered list
// into choices. Numbered follow-up questions still need a written answer.
function optionsFor(detail: string): QuestionItem["options"] {
  const lines = [...detail.matchAll(/^\s*(\d{1,2})[.)][ \t]+(.+)$/gm)];

  const numbered = /\bI (?:suggest|recommend) (?:option )?(\d+)\b/i.exec(
    detail,
  );

  const inline = /\s*\(I (?:suggest|recommend) this\b[^)]*\)/i;

  if (
    lines.length < 2 ||
    lines.length > 24 ||
    lines.some((match, i) => Number(match[1]) !== i + 1)
  )
    return [];

  if (lines.some((line) => line[2].includes("?"))) {
    const suggested = lines.find((line) => inline.test(line[2]));
    const label = suggested?.[2].split(inline)[0].trim();

    return label && label.length <= 512 && !label.includes("?")
      ? [{ label, description: "", recommended: true }]
      : [];
  }

  const options = lines.map(([, number, text]) => {
    const choice = text
      .split(/\s+I (?:suggest|recommend) \d/i)[0]
      .replace(inline, "")
      .trim()
      .replace(/\.$/, "");

    const split = choice.indexOf(": ");

    return {
      label: split > 0 ? choice.slice(0, split) : choice,
      description: split > 0 ? choice.slice(split + 2) : "",
      recommended: numbered?.[1] === number || inline.test(text),
    };
  });

  if (
    options.some(
      (o) => !o.label || o.label.length > 512 || o.description.length > 2000,
    ) ||
    new Set(options.map((o) => o.label)).size !== options.length
  )
    return [];

  return options;
}

export function stageQuestions(problems: readonly StageProblem[]) {
  const items = problems.map(({ title, detail, where }) => {
    const choices = optionsFor(detail);

    const options =
      /skip this question if/i.test(detail) &&
      choices.length < 24 &&
      !choices.some((o) => o.label === "Not applicable")
        ? [...choices, { label: "Not applicable", description: "" }]
        : choices;

    return {
      header: where && where.length <= 160 ? where : "",
      question: title.trim() || detail.trim(),
      detail: title.trim() ? detail.trim() : "",
      multiple:
        options.length > 1 &&
        /one or more|select all|choose multiple/i.test(detail),
      custom: true,
      options,
    };
  });

  return validQuestions(items) ? items : undefined;
}
