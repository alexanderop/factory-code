import java from "highlight.js/lib/languages/java";
import kotlin from "highlight.js/lib/languages/kotlin";
import swift from "highlight.js/lib/languages/swift";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import php from "highlight.js/lib/languages/php";
import ruby from "highlight.js/lib/languages/ruby";
import lua from "highlight.js/lib/languages/lua";
import dart from "highlight.js/lib/languages/dart";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import ini from "highlight.js/lib/languages/ini";
import powershell from "highlight.js/lib/languages/powershell";
import graphql from "highlight.js/lib/languages/graphql";
import hljs from "highlight.js/lib/core";
import typescript from "highlight.js/lib/languages/typescript";
import javascript from "highlight.js/lib/languages/javascript";
import xml from "highlight.js/lib/languages/xml";
import css from "highlight.js/lib/languages/css";
import python from "highlight.js/lib/languages/python";
import bash from "highlight.js/lib/languages/bash";
import json from "highlight.js/lib/languages/json";
import sql from "highlight.js/lib/languages/sql";
import yaml from "highlight.js/lib/languages/yaml";
import diff from "highlight.js/lib/languages/diff";
import go from "highlight.js/lib/languages/go";
import rust from "highlight.js/lib/languages/rust";
import markdown from "highlight.js/lib/languages/markdown";

for (const [name, grammar] of Object.entries({
  java,
  kotlin,
  swift,
  cpp,
  csharp,
  php,
  ruby,
  lua,
  dart,
  dockerfile,
  ini,
  powershell,
  graphql,
  typescript,
  javascript,
  xml,
  css,
  python,
  bash,
  json,
  sql,
  yaml,
  diff,
  go,
  rust,
  markdown,
}))
  hljs.registerLanguage(name, grammar);

hljs.registerAliases(["vue", "html"], { languageName: "xml" });

hljs.registerAliases(["zsh", "shell"], { languageName: "bash" });

export function color(node: HTMLElement, language: string) {
  if (!hljs.getLanguage(language)) return;
  node.className = "language-" + language;
  hljs.highlightElement(node);
}

export function tokens(source: string, language: string) {
  const spans: { from: number; to: number; style: string }[] = [];

  if (!language || !hljs.getLanguage(language) || source.length > 24000)
    return spans;
  const template = document.createElement("template");
  template.innerHTML = hljs.highlight(source, {
    language,
    ignoreIllegals: true,
  }).value;

  const nodes = document.createTreeWalker(
    template.content,
    NodeFilter.SHOW_TEXT,
  );

  let from = 0;

  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    const to = from + (node.textContent?.length ?? 0);
    const style = node.parentElement?.className;

    if (style && from < to) spans.push({ from, to, style });
    from = to;
  }

  return spans;
}
