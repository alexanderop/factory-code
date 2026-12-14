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
