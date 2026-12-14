import { runServer } from "../server/main.ts";
import { demo } from "./example.ts";
import { prepareWorkspace } from "./fixtureWorkspace.ts";

const home = process.env.FACTORY_CODE_HOME;

if (!home) throw Error("This test requires an isolated data directory.");

await prepareWorkspace(home);

await runServer(demo);
