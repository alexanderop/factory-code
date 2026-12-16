export function delimited(
  rows: readonly (readonly string[])[],
  separator: "," | "\t",
) {
  return rows
    .map((row) =>
      row
        .map((value) => {
          const text = value.replace(/[\t\r\n]+/g, " ");

          const safe =
            /^\s*[=+@-]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)
              ? "'" + text
              : text;

          return separator === "," && /[",]/.test(safe)
            ? '"' + safe.replaceAll('"', '""') + '"'
            : safe;
        })
        .join(separator),
    )
    .join(separator === "," ? "\r\n" : "\n");
}
