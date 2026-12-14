import { DurableObject } from "cloudflare:workers";
import { timingSafeEqual } from "node:crypto";

// One FIFO per deployment. The sender has no choice of project, provider,
// prompt or destination. Keep receipts after acknowledgement for deduplication.
export class TriggerInbox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS triggers (id TEXT UNIQUE, delivery TEXT UNIQUE, received INTEGER, done INTEGER)",
    );
  }
  async alarm() {
    this.prune();

    if (this.sql.exec("SELECT 1 FROM triggers LIMIT 1").toArray().length)
      await this.ctx.storage.setAlarm(Date.now() + 3600000);
  }
  prune() {
    this.sql.exec(
      "DELETE FROM triggers WHERE received <= ?",
      Date.now() - 86400000,
    );
  }
  async fetch(request) {
    this.prune();
    const path = new URL(request.url).pathname;

    if (path === "/notify") {
      const id = request.headers.get("idempotency-key");

      if (!id || !/^[a-zA-Z0-9._:-]{1,128}$/.test(id))
        return new Response(null, { status: 400 });

      if (
        !this.sql.exec("SELECT 1 FROM triggers WHERE id=?", id).toArray().length
      ) {
        if (this.sql.exec("SELECT count(*) AS n FROM triggers").one().n >= 1000)
          return new Response(null, { status: 429 });
        this.sql.exec(
          "INSERT INTO triggers VALUES (?,?,?,0)",
          id,
          crypto.randomUUID(),
          Date.now(),
        );
      }

      if ((await this.ctx.storage.getAlarm()) === null)
        await this.ctx.storage.setAlarm(Date.now() + 3600000);

      return new Response(null, { status: 202 });
    }

    if (path === "/next") {
      const [row] = this.sql
        .exec(
          "SELECT delivery FROM triggers WHERE done=0 ORDER BY rowid LIMIT 1",
        )
        .toArray();

      return Response.json(row ?? null, {
        headers: { "cache-control": "no-store" },
      });
    }

    if (path === "/ack") {
      this.sql.exec(
        "UPDATE triggers SET done=1 WHERE delivery=?",
        request.headers.get("x-delivery") ?? "",
      );

      return new Response(null, { status: 204 });
    }

    return new Response(null, { status: 404 });
  }
}

export default {
  fetch(request, env) {
    const path = new URL(request.url).pathname;
    const secret = path === "/notify" ? env.SEND_TOKEN : env.READ_TOKEN;
    const key = Buffer.from(request.headers.get("authorization") ?? "");
    const expected = Buffer.from("Bearer " + secret);

    if (
      request.method !== "POST" ||
      !["/next", "/ack", "/notify"].includes(path) ||
      !secret ||
      secret.length < 32 ||
      env.SEND_TOKEN === env.READ_TOKEN ||
      key.length !== expected.length ||
      !timingSafeEqual(key, expected)
    )
      return new Response(null, { status: 403 });
    const headers = new Headers();

    for (const name of ["idempotency-key", "x-delivery"])
      if (request.headers.has(name))
        headers.set(name, request.headers.get(name));

    return env.INBOX.getByName("host").fetch("https://inbox.invalid" + path, {
      method: "POST",
      headers,
    });
  },
};
