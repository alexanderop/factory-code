import { it, expect, vi } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../server/adapters/sqlite.ts";
import { report } from "../server/adapters/connected.ts";
import { Connected } from "../shared/connected.ts";

it("coordinates separate reset confirmations and retries an unknown outcome with the original key", async ({
  onTestFinished,
}) => {
  const home = mkdtempSync(join(tmpdir(), "factory-credits-"));
  const store = openStore(home, ["codex"]);
  onTestFinished(() => {
    vi.unstubAllEnvs();
    store.close();
    rmSync(home, { force: true, recursive: true });
  });
  const account = crypto.randomUUID();
  writeFileSync(
    join(home, "codex"),
    `#!${process.execPath}
const fs=require("node:fs");
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
 const {id,method,params}=JSON.parse(line);
 if(!id)return;
 let result={};
 if(method.endsWith("read"))result={accountId:"${account}",rateLimits:{},rateLimitResetCredits:{availableCount:1,credits:[{id:"fixture",status:"available",expiresAt:null,title:null}]}};
 if(method.endsWith("consume")){
   const path=__dirname+"/keys";
   fs.appendFileSync(path,params.idempotencyKey+"\\n");
   if(!fs.existsSync(__dirname+"/respond"))process.exit(1);
   result={outcome:"reset"};
 }
 console.log(JSON.stringify({id,result}));
});
`,
    { mode: 0o755 },
  );
  vi.stubEnv("PATH", home);

  const request = (action: Connected) =>
    report(action, { store, runnerModels: vi.fn() }, home);

  const read = async () =>
    (await request(Connected.cases.Quota.make({}))).find((row) => row.token)!
      .token!;

  const redeem = (token: string) =>
    request(Connected.cases.Redeem.make({ token }));

  const tokens = await Promise.all([read(), read()]);
  const attempts = await Promise.allSettled(tokens.map(redeem));
  expect(attempts.map((a) => a.status)).toEqual(["rejected", "rejected"]);
  writeFileSync(join(home, "respond"), "yes");
  expect(await redeem(await read())).toMatchObject([{ detail: "reset" }]);
  const keys = readFileSync(join(home, "keys"), "utf8").trim().split("\n");
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
});
