import { Predicate } from "effect";
import { randomBytes } from "node:crypto";
import {
  createServer,
  request,
  type IncomingMessage,
  type Server,
} from "node:http";
import type { Duplex } from "node:stream";
import { Connected, type Row } from "../../../shared/connected.ts";
import type { Store } from "../../ports.ts";

const key = () => randomBytes(32).toString("base64url");
const cookie = "__Host-factory=";

const joinPage = `<!doctype html><meta name="referrer" content="no-referrer"><title>Factory Code</title><button>Connect this device to Factory Code</button><script>
const token=location.hash.slice(1);history.replaceState(null,"","/join")
document.querySelector("button").onclick=async()=>{const r=await fetch("/pair",{method:"POST",body:token});if(r.ok)location.replace("/");else document.body.textContent="Pairing expired. Request a new link."}
</script>`;

// Run behind a dedicated HTTPS reverse proxy. The workspace remains on loopback.
export function relay(
  workspace: Server,
  store: Pick<Store, "get">,
  publicUrl = process.env.FACTORY_CODE_RELAY_URL,
  port = Number(process.env.FACTORY_CODE_RELAY_PORT || 4550),
) {
  if (!publicUrl) return;
  const url = new URL(publicUrl);

  if (url.protocol !== "https:" || url.origin !== publicUrl)
    throw Error("Set a dedicated HTTPS relay origin without a trailing slash.");

  const sessions = new Map<string, number>(),
    guests = new Map<string, { text: string; until: number }>(),
    pairs = new Map<string, number>(),
    connections = new Map<Duplex, number>();

  const host = () => {
    const addr = workspace.address();

    if (!addr || Predicate.isString(addr)) throw Error("Workspace offline.");

    return addr.port;
  };

  function valid(req: IncomingMessage) {
    const { headers: h } = req;

    if (
      h.host !== url.host ||
      h["sec-fetch-site"] === "cross-site" ||
      h["user-agent"]?.includes("FactoryCodePreview") ||
      (h.origin && h.origin !== publicUrl) ||
      (!["GET", "HEAD"].includes(req.method ?? "") && h.origin !== publicUrl)
    )
      return 0;

    const token = h.cookie
      ?.split(/;\s*/)
      .find((v) => v.startsWith(cookie))
      ?.slice(cookie.length);

    const until = token ? sessions.get(token) : 0;

    return until && until > Date.now() ? until : 0;
  }

  function track(socket: Duplex, until: number) {
    if (!connections.has(socket))
      socket.once("close", () => connections.delete(socket));
    connections.set(socket, until);
  }

  function options(req: IncomingMessage) {
    const port = host(),
      hostName = "127.0.0.1:" + port;

    const headers = {
      ...req.headers,
      host: hostName,
      ...(req.headers.origin ? { origin: "http://" + hostName } : undefined),
    };

    delete headers.cookie;
    delete headers.authorization;

    return {
      hostname: "127.0.0.1",
      port,
      path: req.url,
      method: req.method,
      headers,
    };
  }

  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");

    const deny = () => {
      res.writeHead(403);
      res.end("Device pairing required.");
    };

    if (req.headers.host !== url.host) return deny();

    if (req.url === "/join" && req.method === "GET") {
      res.setHeader("Content-Type", "text/html");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
      );

      return res.end(joinPage);
    }

    if (
      req.url === "/pair" &&
      req.method === "POST" &&
      req.headers.origin === publicUrl
    ) {
      try {
        let token = "";

        for await (const part of req) {
          token += part;

          if (token.length > 64) return deny();
        }

        if ((pairs.get(token) ?? 0) <= Date.now()) return deny();
        pairs.delete(token);
        const id = key();
        sessions.set(id, Date.now() + 86400000);
        res.setHeader(
          "Set-Cookie",
          cookie +
            id +
            "; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400",
        );

        return res.end("OK");
      } catch {
        return deny();
      }
    }

    if (req.url?.startsWith("/guest/") && req.method === "GET") {
      const guest = guests.get(req.url.slice(7));

      if (!guest || guest.until <= Date.now()) return deny();
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      res.setHeader("Content-Type", "text/plain; charset=utf-8");

      return res.end(guest.text);
    }

    const until = valid(req);

    if (
      !until ||
      !req.url?.startsWith("/") ||
      req.url.startsWith("//") ||
      req.url === "/api/agent-browser" ||
      req.url === "/api/agent-aws" ||
      req.url === "/api/aws"
    )
      return deny();
    track(req.socket, until);

    const upstream = request(options(req), (reply) => {
      const headers = reply.headers;
      const policy = headers["content-security-policy"];

      if (Predicate.isString(policy))
        headers["content-security-policy"] = policy.replace(
          "ws://127.0.0.1:" + host(),
          "wss://" + url.host,
        );
      res.writeHead(reply.statusCode ?? 502, headers);
      reply.pipe(res);
    });

    upstream.on("error", () => res.destroy());
    res.once("close", () => upstream.destroy());
    req.pipe(upstream);
  });

  server.on("upgrade", (req, socket, head) => {
    const until = valid(req);

    if (
      !until ||
      req.url !== "/api/terminal" ||
      req.headers.origin !== publicUrl
    )
      return socket.destroy();
    track(socket, until);
    const up = request(options(req));
    up.on("error", () => socket.destroy());
    up.on("response", (response) => {
      response.destroy();
      socket.destroy();
    });
    up.on("upgrade", (response, upstream, extra) => {
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\n" +
          Object.entries(response.headers)
            .map(([k, v]) => k + ": " + v)
            .join("\r\n") +
          "\r\n\r\n",
      );
      upstream.write(head);
      socket.write(extra);
      socket.pipe(upstream).pipe(socket);
      socket.on("error", () => upstream.destroy());
      upstream.on("error", () => socket.destroy());
      socket.once("close", () => upstream.destroy());
    });
    up.end();
  });

  function expire(now: number) {
    for (const [id, until] of sessions) if (until <= now) sessions.delete(id);

    for (const [id, until] of pairs) if (until <= now) pairs.delete(id);

    for (const [id, guest] of guests) if (guest.until <= now) guests.delete(id);

    for (const [socket, until] of connections)
      if (until <= now) socket.destroy();
  }

  const timer = setInterval(() => expire(Date.now()), 30000);
  timer.unref();
  workspace.once("listening", () => server.listen(port, "127.0.0.1"));
  workspace.once("close", () => {
    clearInterval(timer);
    expire(Infinity);
    server.close();
    server.closeAllConnections();
  });

  function issue(action: Connected): Row[] {
    const token = key();

    if (Connected.guards.Revoke(action)) {
      expire(Infinity);

      return [
        {
          title: "Revoked",
          detail: "All devices and guest links disconnected.",
        },
      ];
    }

    if (Connected.guards.Pair(action)) {
      pairs.set(token, Date.now() + 300000);

      return [
        {
          title: "Full access · use once within 5 minutes",
          detail: "Only share with a trusted device. Expires after 24 hours.",
          link: publicUrl + "/join#" + token,
        },
      ];
    }

    if (!Connected.isAnyOf(["Share", "ShareReview"])(action))
      throw Error("Choose a conversation or review.");
    const review = Connected.guards.ShareReview(action);

    const text = review
      ? [
          action.repo + " #" + action.item.number + " · " + action.item.title,
          action.item.head,
          action.item.body,
          ...action.item.files.map((f) => f.path + "\n" + f.patch),
        ].join("\n\n")
      : store
          .get(action.id)
          .entries.flatMap((e) =>
            ["request", "result"].includes(e.kind)
              ? [e.kind + "\n" + e.text]
              : [],
          )
          .join("\n\n");

    if (guests.size >= 50 || text.length > 2000000)
      throw Error("Too many guest links or thread too long.");
    guests.set(token, { text, until: Date.now() + 3600000 });

    return [
      {
        title: "Read-only guest snapshot",
        detail: review
          ? "PR description and patches. Expires in one hour."
          : "Requests and results only. Expires in one hour.",
        link: publicUrl + "/guest/" + token,
      },
    ];
  }

  return { issue, server };
}
