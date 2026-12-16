export const scenarios = [
  [
    "Feature",
    "[feature] Add label search. Ask me which match style I want before planning. Verify with a test.",
  ],
  [
    "Bug fix",
    "[bug] The seeded board overcounts points. Reproduce the issue and fix the total. Preserve the displayed issue count.",
  ],
  [
    "Refactor",
    "[refactor] Extract a priority rank helper without changing issue order. Pin tie-breaking with a test.",
  ],
  [
    "Rework",
    "[feature] [rework] Add label search. Send the first implementation back from verification with evidence.",
  ],
  [
    "Retry",
    "[feature] [retry] Add label search. Simulate an interrupted build once so I can retry it.",
  ],
  ["Guardrail", "[guard] Exercise the protected workflow hook in the disposable scripted sandbox."],
  [
    "Background",
    "[feature] [slow] Add label search. Take enough time to let me switch projects, reload or cancel.",
  ],
] as const;
