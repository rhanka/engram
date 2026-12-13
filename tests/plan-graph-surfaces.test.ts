import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it, vi } from "vitest";
import { serve } from "../src/serve.js";
import { fixture } from "./helpers/plan-graph.js";

const queries = [
  { tool: "plan_blocked_by", args: { id: "blocker-A" }, cli: ["blocked-by", "blocker-A"], key: "impacted" },
  { tool: "plan_critical_path", args: { goal: "goal-A" }, cli: ["critical-path", "goal-A"], key: "path" },
  { tool: "plan_ready_idle", args: {}, cli: ["ready"], key: "idle" },
  { tool: "plan_wsjf_rank", args: {}, cli: ["rank"], key: "ranked" },
];

it("serves each plan query as MCP JSON via the normal graph loader", async () => {
  const { graphPath } = fixture();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const serving = serve(graphPath, serverTransport);
  const client = new Client({ name: "plan-test", version: "0.0.0" });
  try {
    await client.connect(clientTransport);
    for (const { tool, args, key } of queries) {
      const response = await client.callTool({ name: tool, arguments: args });
      const [content] = response.content as Array<{ type: string; text: string }>;
      expect(content?.type).toBe("text");
      expect(JSON.parse(content!.text)[key].length).toBeGreaterThan(0);
    }
  } finally {
    await client.close();
    await clientTransport.close();
    await serving;
  }
});

it("runs all CLI subcommands in JSON mode and prints a human table", async () => {
  const { graphPath } = fixture();
  const before = readFileSync(graphPath, "utf8");
  const { main } = await import("../src/cli.js");
  const originalArgv = process.argv;
  const output = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const exit = vi.spyOn(process, "exit").mockImplementation(code => { throw new Error(`exit ${code}`); });
  try {
    for (const { cli, key } of queries) {
      process.argv = [...originalArgv.slice(0, 2), "plan", ...cli, "--graph", graphPath, "--json"];
      output.mockClear();
      await main();
      expect(JSON.parse(output.mock.lastCall![0])[key].length).toBeGreaterThan(0);
    }
    process.argv = [...originalArgv.slice(0, 2), "plan", "rank", "--graph", graphPath];
    output.mockClear();
    await main();
    expect(output.mock.lastCall![0]).toMatch(/ID\s+Score[\s\S]*lot-6/);
    expect(readFileSync(graphPath, "utf8")).toBe(before);
  } finally {
    process.argv = originalArgv;
    output.mockRestore();
    exit.mockRestore();
  }
});
