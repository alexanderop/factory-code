import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect, vi } from "vitest";
import {
  acpModels,
  openCodeModels,
} from "../server/adapters/agents/acpOptions.ts";
import { acpTurn } from "../server/adapters/agents/acp.ts";
import { discover } from "../server/adapters/agents/discovery.ts";

it("keeps grouped model IDs unique and assigns effort only to the current selector", () => {
  const response = {
    models: {
      currentModelId: "ignored",
      availableModels: [{ modelId: "ignored", name: "Old" }],
    },
    configOptions: [
      {
        category: "model",
        id: "provider",
        type: "select",
        currentValue: "one/a",
        options: [
          {
            group: "one",
            options: [
              { value: "one/a", name: "A" },
              { value: "one/a", name: "duplicate" },
            ],
          },
          {
            group: "two",
            options: [
              { value: "two/a", name: "A" },
              { value: "--invalid", name: "invalid" },
            ],
          },
        ],
      },
      {
        category: "thought_level",
        id: "depth",
        type: "select",
        currentValue: "high",
        options: [
          { value: "high", name: "High" },
          { value: "deepest", name: "Unknown" },
          { value: "high", name: "High" },
        ],
      },
    ],
  };

  expect(acpModels("gemini", response)).toMatchObject([
    {
      provider: "gemini",
      model: "one/a",
      name: "A",
      levels: ["high"],
      preferred: "high",
    },
    { provider: "gemini", model: "two/a", levels: [], preferred: "" },
  ]);
  expect(acpModels("acp", { models: response.models })).toMatchObject([
    { model: "ignored", name: "Old" },
  ]);
  expect(
    openCodeModels(
      "Tip: check your login\nfoo/bar\nfoo/bar\n--bad/id\r\nabc/def:v2\n",
    ),
  ).toMatchObject([{ model: "foo/bar" }, { model: "abc/def:v2" }]);
});

it("deduplicates probes, handles late options, refreshes the cache and deletes only its probe session", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "factory-acp-test-"));
  const log = join(dir, "methods");
  const file = join(dir, "agent.cjs");
  onTestFinished(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { force: true, recursive: true });
  });
  writeFileSync(
    file,
    `
 const send=message=>console.log(JSON.stringify({jsonrpc:"2.0",...message}))
 const sessionId="probe"
 const configOptions=[{id:"model",type:"select",currentValue:"demo",options:[{value:"demo",name:"Demo"},{value:"other",name:"Other"}]}]
 require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
  const {id,method,params}=JSON.parse(line)
  require("node:fs").appendFileSync(${JSON.stringify(log)},method+"\\n")
  if(method==="initialize")send({id,result:{protocolVersion:1,agentCapabilities:{sessionCapabilities:{delete:{}}}}})
  if(method==="session/new"){
    send({id,result:{sessionId}})
    setImmediate(()=>send({method:"session/update",params:{sessionId,update:{sessionUpdate:"config_option_update",configOptions}}}))
  }
  if(method==="session/delete"&&params.sessionId===sessionId)send({id,result:{}})
 })
 `,
  );
  vi.stubEnv("FACTORY_CODE_ACP", process.execPath);
  vi.stubEnv("FACTORY_CODE_ACP_ARGS", JSON.stringify([file]));

  const read = (refresh = false) =>
    discover(["acp"], refresh, dir, { provider: "acp", model: "" });

  const [first, second] = await Promise.all([read(), read()]);
  expect(first.models.map((row) => row.model)).toEqual(["demo", "other"]);
  expect(first).toEqual(second);
  expect(await read()).toEqual(first);
  const probe = "initialize\nsession/new\nsession/delete\n";
  expect(readFileSync(log, "utf8")).toEqual(probe);
  await read(true);
  expect(readFileSync(log, "utf8")).toEqual(probe.repeat(2));
});

it("sets the explicitly requested current model before effort and never prompts after rejection", async () => {
  const source = `
 const send=message=>console.log(JSON.stringify({jsonrpc:"2.0",...message}))
 const config={id:"picker",category:"model",type:"select",currentValue:"chosen",options:[{value:"chosen",name:"Chosen"}]}
 const depth={id:"level",category:"thought_level",type:"select",currentValue:"high",options:[{value:"high",name:"High"}]}
 let step=0
 require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
   const {id,method,params}=JSON.parse(line)
   if(method==="initialize")return send({id,result:{protocolVersion:1}})
   if(method==="session/new")return send({id,result:{sessionId:"s",configOptions:[config]}})
   if(method==="session/set_config_option"){
     if(step===0&&params.configId==="picker"&&params.value==="chosen")step++
     else if(step===1&&params.configId==="level"&&params.value==="high")step++
     else return send({id,error:{code:-32602,message:"PRIVATE"}})
     return send({id,result:{configOptions:[config,depth]}})
   }
   if(method==="session/prompt"&&step===2)return send({id,result:{stopReason:"end_turn"}})
   send({id,error:{code:-1}})
 })
 `;

  const turn = (model: string, effort: "high" | "max") =>
    acpTurn(
      { cli: process.execPath, args: ["-e", source] },
      process.cwd(),
      model,
      "hello",
      AbortSignal.timeout(3000),
      () => {},
      undefined,
      effort,
    );

  await expect(turn("chosen", "high")).resolves.toBe("Agent finished.");
  await expect(turn("chosen", "max")).rejects.toThrow("does not offer");
  await expect(turn("rejected", "high")).rejects.toThrow(
    "ACP rejected session/set_config_option",
  );
});
