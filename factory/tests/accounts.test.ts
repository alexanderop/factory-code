import { expect, it } from "vitest";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { AccountChange } from "../shared/accounts.ts";
import {
  accounts,
  agentEnvironment,
  accountId,
  serverFlags,
  withAccount,
} from "../server/adapters/accounts.ts";

it("keeps running profiles isolated when switching accounts and never returns stored secrets", async () => {
  const home = mkdtempSync(join(tmpdir(), "factory-code-profiles-"));
  const update = (change: AccountChange) => accounts(home, change);
  const actions = AccountChange.cases;
  const provider = "codex";

  try {
    const [first] = update(actions.Add.make({ provider, name: "First" }));
    const [, second] = update(actions.Add.make({ provider, name: "Second" }));
    expect(() => update(actions.Add.make({ provider, name: "FIRST" }))).toThrow(
      "unique",
    );
    const id = first.id;
    const name = "EXAMPLE_TOKEN";
    const value = crypto.randomUUID();
    update(actions.Secret.make({ id, name, value }));
    update(actions.Secret.make({ id, name: "OPENAI_API_KEY", value }));
    expect(() =>
      update(
        actions.Secret.make({ id: second.id, name: "OPENAI_API_KEY", value }),
      ),
    ).toThrow("already belongs");
    update(actions.Forget.make({ id, name: "OPENAI_API_KEY" }));
    update(
      actions.Server.make({
        id,
        server: {
          name: "docs",
          command: "fixture",
          args: ["--stdio"],
          enabled: true,
          secrets: [name],
        },
      }),
    );

    const activate = (id: string) =>
      update(actions.Activate.make({ id, provider }));

    expect(JSON.stringify(activate(id))).not.toContain(value);
    expect(
      readFileSync(join(home, "accounts", "profiles.enc")).includes(value),
    ).toBe(false);
    expect(statSync(join(home, "accounts", "key")).mode & 0o077).toBe(0);

    const running = withAccount(home, provider, async () => {
      await Promise.resolve();
      expect(accountId()).toBe(id);
      expect(agentEnvironment().CODEX_HOME).toBe(join(home, "accounts", id));
      expect(agentEnvironment()[name]).toBe(value);
      expect(serverFlags(provider).join(" ")).toContain(name);
      expect(serverFlags(provider).join(" ")).not.toContain(value);
    });

    activate(second.id);
    withAccount(home, provider, () => {
      expect(accountId()).toBe(second.id);
      expect(agentEnvironment()[name]).not.toBe(value);
      expect(serverFlags(provider)).toEqual([]);
    });
    await running;
    expect(accountId()).toBe("");
    activate(id);
    update(actions.Forget.make({ id, name }));
    expect(() => withAccount(home, provider, () => undefined)).toThrow(
      /missing MCP secrets/,
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
