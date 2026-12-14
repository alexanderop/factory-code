import { archiveEntries, entryLimit } from "../../../shared/documentKinds.ts";
import type { Item } from "./protocol.ts";

export function normalize(raw: string) {
  if (raw.length > 1024 || /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(raw))
    return "";

  const parts = raw
    .replaceAll("\\", "/")
    .split("/")
    .filter((p) => p && p !== ".");

  if (parts.includes("..") || parts.length > 64 || /^[a-z]:/i.test(parts[0]))
    return "";

  return parts.join("/");
}

export class ArchiveError extends Error {}

type Read = (password: string) => Promise<Blob>;

type Member = { item: Item; read: Read | null };

export function catalog() {
  const nodes = new Map<string, Member>();
  let total = 0;
  let skipped = 0;

  return {
    count() {
      if (++total > archiveEntries)
        throw new ArchiveError("Archives can contain up to 2,048 entries.");
    },
    skip() {
      skipped++;
    },
    add(
      name: string,
      size: number,
      date: Date | undefined,
      encrypted: boolean,
      read: Read | null,
    ) {
      const path = normalize(name);

      if (!path || !Number.isSafeInteger(size) || size < 0) {
        skipped++;

        return;
      }

      const modified = date?.getTime() || 0;
      nodes.set(path, {
        item: { path, size, modified, encrypted, directory: !read },
        read,
      });
    },
    link(name: string, target: string) {
      const member = nodes.get(normalize(target));
      const path = normalize(name);

      if (path && member?.read)
        nodes.set(path, { ...member, item: { ...member.item, path } });
      else skipped++;
    },
    list() {
      return { items: Array.from(nodes.values(), (n) => n.item), skipped };
    },
    async read(path: string, password: string) {
      const member = nodes.get(path);

      if (!member?.read) throw new ArchiveError("File unavailable.");

      if (member.item.size > entryLimit)
        throw new ArchiveError("Open files up to 10 MiB inside an archive.");
      const blob = await member.read(password);

      if (blob.size !== member.item.size)
        throw new ArchiveError("The archived file is incomplete.");

      return blob;
    },
  };
}

export type Catalog = ReturnType<typeof catalog>;

const order = new Intl.Collator(undefined, { numeric: true });

export function rows(items: readonly Item[], folder: string, filter: string) {
  const found = new Map<string, Item>();
  const query = filter.trim().toLowerCase();

  for (const item of items) {
    if (!item.path.startsWith(folder)) continue;
    const relative = item.path.slice(folder.length);

    if (query && !relative.toLowerCase().includes(query)) continue;
    const separator = relative.indexOf("/");

    if (!query && separator >= 0) {
      const path = folder + relative.slice(0, separator);

      if (!found.has(path + "/"))
        found.set(path + "/", {
          path,
          directory: true,
          encrypted: false,
          size: 0,
          modified: 0,
        });
    } else found.set(item.path + (item.directory ? "/" : ""), item);
  }

  return Array.from(found.values()).sort(
    (a, b) =>
      Number(b.directory) - Number(a.directory) ||
      order.compare(a.path, b.path),
  );
}
