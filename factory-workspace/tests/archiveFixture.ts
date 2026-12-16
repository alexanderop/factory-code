import {
  BlobReader,
  BlobWriter,
  TextReader,
  ZipWriter,
} from "@zip.js/zip.js/index-native.js";
import { packTar } from "modern-tar";

export const secret = "orchard-311";

export const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><script>alert("bad")</script><image href="https://example.org/a.png"/><circle cx="80" cy="45" r="36" fill="#009875"/></svg>';

export const note =
  "A note for the field guide.\nMeet me at the orchard.\nBring a second FIELD GUIDE.\n";

export async function zipFixture() {
  const zip = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  await zip.add("docs/guide.txt", new TextReader(note));
  await zip.add("docs/badge.svg", new TextReader(svg));
  await zip.add(
    "docs/data.bin",
    new BlobReader(new Blob([new Uint8Array([0, 5, 7, 9])])),
  );
  await zip.add("src/main.ts", new TextReader('const fruit = "plum";\n'));
  await zip.add("private.txt", new TextReader("Notes on pear trees"), {
    password: secret,
    encryptionStrength: 3,
  });
  await zip.add("legacy.txt", new TextReader("Older notes"), {
    password: secret,
    zipCrypto: true,
  });
  await zip.add("empty/", undefined, { directory: true });

  return Buffer.from(await (await zip.close()).arrayBuffer());
}

export function compress(data: Blob) {
  return new Response(
    data.stream().pipeThrough(new CompressionStream("gzip")),
  ).blob();
}

export async function tarFixture() {
  const notes = Array.from({ length: 105 }, (_, i) => ({
    header: { name: "notes/" + (i + 1) + ".txt", size: note.length },
    body: note,
  }));

  return new Blob([
    await packTar([
      ...notes,
      {
        header: {
          name: "shortcut",
          size: 0,
          type: "symlink",
          linkname: "notes/1.txt",
        },
      },
      {
        header: {
          name: "backup",
          size: 0,
          type: "link",
          linkname: "notes/1.txt",
        },
      },
    ]),
  ]);
}
