import type { Factory } from "../../shared/contracts.ts";

export function chatFactory(provider: string): Factory {
  return {
    name: "Direct thread",
    path: "",
    source: "",
    warning: "",
    workers: [
      {
        id: "agent",
        role: "foreman",
        body: "Help with the user's request in this workspace.",
        provider,
        model: "",
      },
    ],
    start: [{ to: "chat", when: "" }],
    steps: [
      {
        id: "chat",
        label: "Agent",
        worker: "agent",
        prompt: "Answer the latest request.",
        inputs: "",
        outputs: "",
        gate: null,
        edges: [{ to: "end", when: "" }],
      },
    ],
  };
}
