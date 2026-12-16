export const isMarkdown = (path: string) =>
  /\.(?:md|mdx|markdown|mdown|mkd)$/i.test(path);

const position =
  /(?:#L([1-9]\d{0,6})(?:-L?([1-9]\d{0,6}))?|:([1-9]\d{0,6})(?::([1-9]\d{0,6}))?)$/i;

export function locationOf(href: string) {
  const match = position.exec(href);

  if (!match) return null;
  const from = Number(match[1] ?? match[3]);

  return {
    from,
    to: Math.max(from, Number(match[2] ?? from)),
    column: Number(match[4] ?? 0),
  };
}

export function destination(href: string, root?: string, document = "") {
  if (/^https?:\/\//i.test(href)) {
    try {
      const url = new URL(href);

      if (!url.username && !url.password) return { url: url.href };
    } catch {
      return;
    }

    return;
  }

  if (!root || /[?]/.test(href)) return;

  let path: string;

  try {
    path = decodeURIComponent(href.replace(position, "").split("#")[0]);
  } catch {
    return;
  }

  if (!path || /[\\:\p{Cc}]/u.test(path) || path.startsWith("//")) return;
  const absolute = path.startsWith("/");

  if (absolute && !path.startsWith(root + "/")) return;
  const segments = absolute ? [] : document.split("/").slice(0, -1);

  for (const segment of (absolute ? path.slice(root.length + 1) : path).split(
    "/",
  )) {
    if (!segment || segment === ".") continue;

    if (segment === "..") {
      if (!segments.pop()) return;
    } else {
      segments.push(segment);
    }
  }

  if (segments.length && !segments.includes(".git"))
    return { path: segments.join("/") };
}
