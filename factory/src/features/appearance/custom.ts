// Device-only rules. Limit selectors to workspace surfaces and declarations to
// presentation so that recovery controls, dialogs and network access stay out.
const targets = [
  ".sidebar",
  ".composer",
  ".bubble",
  ".feed",
  ".report",
  ".topbar",
  ".right-panel",
  ".shell-panel",
  ".markdown",
  ".stream",
];

const property =
  /^(?:background-color|color|border(?:-radius|-color|-width|-style)?|box-shadow|text-shadow|font-(?:size|weight|style|family)|line-height|letter-spacing|padding(?:-inline|-block)?|gap)$/;

export const example =
  ".bubble { border-radius: 6px; }\n.composer { border-color: var(--accent); }";

export function customRules(source: string) {
  let rules = "";
  let rest = source.trim();

  while (rest) {
    const rule = /^([.\w-]+)\s*\{([^{}]+)\}/.exec(rest);

    if (!rule || !targets.includes(rule[1]))
      throw Error(
        "Choose one of these selectors for each rule: " + targets.join(", "),
      );

    for (const pair of rule[2].split(";")) {
      if (!pair.trim()) continue;
      const [name, value, ...extra] = pair.split(":").map((v) => v.trim());

      if (
        !property.test(name) ||
        !value ||
        extra.length ||
        !/^[a-zA-Z0-9_#%., ()-]+$/.test(value) ||
        [...value.matchAll(/([\w-]+)\s*\(/g)].some(
          ([, fn]) =>
            !["var", "rgb", "rgba", "hsl", "hsla", "calc"].includes(fn),
        )
      )
        throw Error(
          "Use simple color, border, typography, spacing or shadow declarations.",
        );
    }

    rules += ".shell " + rule[0] + "\n";
    rest = rest.slice(rule[0].length).trim();
  }

  return rules;
}
