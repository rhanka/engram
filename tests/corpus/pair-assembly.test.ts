import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Command } from "commander";
import { afterEach, expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { bindArrowProfile } from "../../src/corpus/arrow.js";
import { registerCorpusCommands } from "../../src/corpus/commands.js";
import { digestFor } from "../../src/corpus/identity.js";
import type { SealedRelease } from "../../src/corpus/manifest.js";
import { assemblePair } from "../../src/corpus/pair-assembly.js";
import { decodeCorpusTables, rawSha256 } from "../../src/corpus/verify-row-tables.js";
import { verifyCorpusRows } from "../../src/corpus/verify-rows.js";

let temp: string | undefined;
afterEach(() => { if (temp) rmSync(temp, { recursive: true, force: true }); });

it("assembles with contract assets alone in the input root", async () => {
  mkdirSync(".tmp/tmpdir", { recursive: true });
  temp = mkdtempSync(".tmp/tmpdir/pair-assets-");
  cpSync("contracts", join(temp, "contracts"), { recursive: true });
  cpSync("tests/fixtures/corpus/l04", join(temp, "tests/fixtures/corpus/l04"), { recursive: true });
  const out = join(temp, "delivery");
  await assemblePair({ root: temp, spec: "tests/fixtures/corpus/c08/pair-set.json",
    pin: "tests/fixtures/corpus/backend-template-v1.json", out });
  expect(existsSync(join(out, "c08/paired-handoff.json"))).toBe(true);
});

it("assembles a catalogued conformance delivery with canonical indexes, four native releases and two literal contrasts", async () => {
  mkdirSync(".tmp/tmpdir", { recursive: true });
  temp = mkdtempSync(".tmp/tmpdir/pair-assembly-");
  const out = join(temp, "delivery"), spec = "tests/fixtures/corpus/c08/pair-set.json";
  const program = new Command().exitOverride().configureOutput({ writeErr: () => {} });
  registerCorpusCommands(program);
  const args = ["projection", "pair-assemble", "--spec", spec, "--pin", "tests/fixtures/corpus/backend-template-v1.json", "--out", out];
  await program.parseAsync(args, { from: "user" });
  const artifact = (path: string) => readFileSync(join(out, path));
  const json = (path: string) => JSON.parse(artifact(path).toString("utf8"));
  const profile = await bindArrowProfile(join(out, "kit"));
  const inventory = json("kit/inventory.json").filter((entry: Record<string, unknown>) => entry.release_id);
  expect(inventory).toHaveLength(4);
  expect(new Set(inventory.map((entry: { release_id: string }) => entry.release_id)).size).toBe(4);
  expect(artifact("c08/pair-set.json")).toEqual(readFileSync(spec));
  const pair = json("c08/paired-handoff.json");
  expect(pair).toMatchObject({
    input_sha256: rawSha256(artifact("c08/pair-set.json")),
    issuer: "@sentropic/engram",
    release_ids: inventory.map((entry: { release_id: string }) => entry.release_id),
  });
  const assertionsByFamily = new Map<string, ReturnType<typeof decodeCorpusTables>["assertions"]>();
  for (const [line, answers] of Object.entries({ train: ["café on the ridge", "garden after rain"], dev: ["lantern by the dock", "moon over the inlet"] })) {
    for (const [i, side] of (["a", "b"] as const).entries()) {
      expect(pair[line].paths[side].leaf_literal).toBe(answers[i]);
      expect(pair[line].paths[side].hops).toHaveLength(3);
    }
    expect(pair[line].withdrawn.surviving_assertion_ids).toHaveLength(1);
  }
  const indexes: Record<string, unknown> = {};
  for (const side of ["a", "b"] as const) {
    const handoff = json(`c08/${side}/handoff.json`);
    indexes[side] = handoff.release_index;
    expect(handoff).toMatchObject({ input_sha256: rawSha256(readFileSync(spec)), permitted_use: "conformance" });
    expect(handoff.source_plan_digest).toBe(digestFor("engram-corpus/pilot-index/v1", handoff.release_index));
    const canonicalIndex = artifact(`c08/${side}/release-index.canonical.json`);
    expect(canonicalIndex.toString()).toBe(canonicalBytes(handoff.release_index));
    const preimage = artifact(`c08/${side}/source-plan.preimage`);
    expect(preimage).toEqual(Buffer.concat([Buffer.from("engram-corpus/pilot-index/v1\0"), canonicalIndex]));
    expect(rawSha256(preimage)).toBe(handoff.source_plan_digest);
    expect(handoff).not.toHaveProperty("acknowledgment");
    expect(handoff).not.toHaveProperty("revocable_bindings");
    for (const file of handoff.files) expect(rawSha256(artifact(`c08/${side}/${file.path}`))).toBe(file.sha256);
    for (const [split, family] of [["train", "c08-train"], ["validation", "c08-dev"]]) {
      const path = `c08/${side}/releases/${split}/${family}`, manifest: SealedRelease = json(`${path}/manifest.json`);
      expect(manifest.policies).toMatchObject({ permitted_use: "conformance", byte_view: "committed-source" });
      expect(manifest.lifecycle).toEqual({ withdrawn_assertion_ids: expect.any(Array) });
      const logical_state_digest = verifyCorpusRows(profile, join(out, path), manifest);
      expect(inventory).toContainEqual(expect.objectContaining({ release_id: manifest.release_id, logical_state_digest }));
      const assertions = decodeCorpusTables(profile, join(out, path), manifest.files).assertions!;
      if (side === "a") {
        assertionsByFamily.set(family, assertions);
      } else {
        const previous = assertionsByFamily.get(family)!;
        const withdrawn = new Set(manifest.lifecycle.withdrawn_assertion_ids);
        const previousFacts = new Map(previous.map((row) => [row.assertion_id, row.fact_key]));
        const withdrawnFacts = new Set([...withdrawn].map((id) => previousFacts.get(id)));
        expect(assertions.filter((row) => withdrawn.has(row.assertion_id as string))).toEqual([]);
        expect(assertions.some((row) => withdrawnFacts.has(row.fact_key) &&
          previousFacts.get(row.assertion_id) === row.fact_key)).toBe(true);
      }
    }
  }
  expect(artifact("release-index.canonical.json").toString()).toBe(canonicalBytes(indexes));
  for (const file of pair.files) expect(rawSha256(artifact(file.path))).toBe(file.sha256);
  expect(existsSync(join(out, ".git"))).toBe(false);
});
