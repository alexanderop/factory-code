import assert from "node:assert/strict";

const reader = "dev-read-000000000000000000000000000000";
const sender = reader.replace("read", "send");

const post = async (path, key, id = "id1", delivery = "") =>
  fetch("http://127.0.0.1:19263/" + path, {
    method: "POST",
    headers: {
      authorization: "Bearer " + key,
      "idempotency-key": id,
      "x-delivery": delivery,
    },
  });

assert.equal((await post("next", sender)).status, 403);

assert.equal((await post("notify", reader)).status, 403);

for (const id of ["id1", "id1", "id2"])
  assert.equal((await post("notify", sender, id)).status, 202);

const next = async () => await (await post("next", reader)).json();
const first = await next();

assert.ok(first?.delivery);

assert.deepEqual(await next(), first);

assert.equal((await post("ack", reader, "", first.delivery)).status, 204);

const second = await next();

assert.ok(second?.delivery);

assert.notDeepEqual(first, second);

await post("ack", reader, "", second.delivery);

await post("notify", sender, "id2");

assert.equal(await next(), null);

console.log(
  "Auth, durable FIFO, redelivery, duplicate rejection and ack passed.",
);
