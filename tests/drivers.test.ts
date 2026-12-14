import { it, expect, vi } from "vitest";
import { acpCommand, acpTurn } from "../server/adapters/agents/acp.ts";
import { capabilities } from "../server/adapters/agents/discovery.ts";
import { providerOutput } from "../server/adapters/agents/provider-output.ts";

it("initializes ACP, selects a model, reviews a tool and receives streamed text", async () => {
  const source = `
 const send=data=>console.log(JSON.stringify({jsonrpc:"2.0",...data}))
 require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
  const {id,method,params,result}=JSON.parse(line)
  if(method==="initialize")send({id,result:{protocolVersion:1}})
  if(method==="session/new")send({id,result:{sessionId:"s1"}})
  if(method==="session/set_model"&&params.modelId==="default")send({id,result:{}})
  if(method==="session/prompt")send({id:"tool",method:"session/request_permission",params:{sessionId:"s1",toolCall:{title:"Check",rawInput:{command:"test"}},options:[{kind:"allow_once",optionId:"yes"}]}})
  if(id==="tool"&&result.outcome.optionId==="yes"){
    for(const text of ["Test"," passed"])send({method:"session/update",params:{sessionId:"s1",update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text}}}})
    send({id:4,result:{stopReason:"end_turn"}})
  }
 })
 `;

  const result = await acpTurn(
    { cli: process.execPath, args: ["-e", source] },
    process.cwd(),
    "default",
    "Review",
    AbortSignal.timeout(3000),
    () => {},
    (job, reply) => {
      expect(job.title).toBe("Check");
      queueMicrotask(() => reply("allow"));

      return () => {};
    },
  );

  expect(result).toBe("Test passed");
  expect(acpCommand("gemini")?.args).toEqual(["--acp"]);
  expect(acpCommand("opencode")?.args).toEqual(["acp"]);
  expect(acpCommand("copilot")).toEqual({
    cli: "copilot",
    args: ["--acp", "--stdio"],
  });
});

it("scopes Claude initialization to the request and filters capabilities", () => {
  const catalog = JSON.stringify({
    type: "control_response",
    response: {
      request_id: "1",
      subtype: "success",
      response: {
        models: [
          {
            value: "opus",
            displayName: "Opus",
            supportedEffortLevels: ["medium", "unknown"],
          },
          { value: "--invalid" },
        ],
      },
    },
  });

  expect(capabilities(catalog, "other", [])).toEqual([]);
  expect(capabilities(catalog, "1", [])).toMatchObject([
    { model: "opus", levels: ["medium"] },
  ]);
  const report = vi.fn();
  const stream = providerOutput(report);
  stream.write(
    JSON.stringify({
      type: "system",
      subtype: "task_notification",
      task_id: "job",
      status: "completed",
      summary: "Checks passed",
    }) + "\n",
  );
  stream.finish();
  expect(report).toHaveBeenCalledWith(
    "Background task · job · completed · Checks passed",
  );
});
