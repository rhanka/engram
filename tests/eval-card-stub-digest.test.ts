// EM-M0 (SPEC §2 stub paragraph, §5.4, §9.3): engram.eval.card-stub/v1 — digest, preimage and freezing.
// Fixtures build their own parser with createCardStubParser + createTrioValidator (L01F style):
// the production parseCardStub binds the frozen production validateJudgeTrio and takes one
// argument, so no test seam can weaken the production rows (production seats are still unpinned).
// Parsing and closedness assertions live in eval-card-stub.test.ts.
import { describe, expect, it } from "vitest";
import { canonicalBytes, digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { createTrioValidator, type SeatRow } from "../src/eval/seat-registry.js";
import type { JudgeIdentity, JudgeSeat, Sha256Hex } from "../src/eval/judge-types.js";
import { createCardStubParser, judgeConfigDigest, stubDigestOf, type CardStub, type CardStubJudgeConfig } from "../src/eval/task-card.js";

const D1 = "a".repeat(64);
const D_MISSION = "c".repeat(64);
const D_FIELD = "d".repeat(64);
const id = (model: string, modelVersion: string | null): JudgeIdentity => ({ model, modelVersion, promptDigest: D1, promptId: "rubric-1" });
const A = id("model-a", "va"), B = id("model-b", "vb"), C = id("model-c", "vc");
const row = (seatId: string, maker: string, model: string | null, modelVersion: string | null): SeatRow =>
  ({ provider: "mesh", seatId, maker, model, modelVersion });
const ROWS: readonly SeatRow[] = [
  row("atlas-seat-1", "atlas", "model-a", "va"), row("atlas-seat-2", "atlas", "model-c2", "vc2"),
  row("boreal-seat-1", "boreal", "model-b", "vb"), row("cobalt-seat-1", "cobalt", "model-c", "vc"),
];
const seat = (seatId: string, identity: JudgeIdentity): JudgeSeat => ({ provider: "mesh", seatId, identity });
const sA = () => seat("atlas-seat-1", A), sB = () => seat("boreal-seat-1", B), sC = () => seat("cobalt-seat-1", C);
const parse = createCardStubParser(createTrioValidator(ROWS));
const CONFIG: Record<string, unknown> = {
  judgeConfigId: "cfg-1", primaryA: sA(), primaryB: sB(), tieBreaker: sC(),
  tieBreakBudget: { maxTieBreakRate: 0.25, maxTieBreakCalls: 8 }, tieBreakPartitions: ["dev"], sealedMakerAllowlist: ["atlas", "boreal"],
};
const BASE: Record<string, unknown> = {
  schema: "engram.eval.card-stub/v1", taskId: "task-office", cardVersion: "1.0.0",
  missionDigest: D_MISSION, fieldSchemaDigest: D_FIELD, judgeConfig: CONFIG, claimLevel: "discovery",
};
const config = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ ...CONFIG, ...over });
const value = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ ...BASE, ...over });
const reasonOf = (input: unknown, parser = parse): string => {
  const parsed = parser(input);
  if (parsed.ok) throw new Error("fixture accepted a stub it must refuse");
  return parsed.reason;
};
const accepted = (input: unknown): { readonly stub: CardStub; readonly stubDigest: Sha256Hex } => {
  const parsed = parse(input);
  if (!parsed.ok) throw new Error(`fixture refused a valid stub: ${parsed.reason}`);
  return parsed;
};

describe("eval card stub digest (EM-M0, SPEC §2, §5.4, §9.3)", () => {
  it("parsed_stub_freezes_every_nested_node", () => {
    const judgeConfig = accepted(value()).stub.judgeConfig;
    const nodes = [judgeConfig, judgeConfig.tieBreakBudget, judgeConfig.tieBreakPartitions, judgeConfig.sealedMakerAllowlist,
      judgeConfig.primaryA, judgeConfig.primaryB, judgeConfig.tieBreaker,
      judgeConfig.primaryA.identity, judgeConfig.primaryB.identity, judgeConfig.tieBreaker.identity];
    expect(nodes.map((node) => Object.isFrozen(node)), "every parsed node is frozen").toEqual(nodes.map(() => true));
    const rate = judgeConfig.tieBreakBudget as { maxTieBreakRate: number };
    expect(() => { rate.maxTieBreakRate = 0.99; }).toThrow(TypeError);
    const mutableSeat = judgeConfig.primaryA as { seatId: string };
    expect(() => { mutableSeat.seatId = "atlas-seat-2"; }).toThrow(TypeError);
    const absentCeiling = accepted(value({ judgeConfig: config({ tieBreakBudget: { maxTieBreakRate: 0.25 } }) })).stub.judgeConfig;
    const absentNodes = [absentCeiling, absentCeiling.tieBreakBudget, absentCeiling.tieBreakPartitions, absentCeiling.sealedMakerAllowlist,
      absentCeiling.primaryA, absentCeiling.primaryB, absentCeiling.tieBreaker,
      absentCeiling.primaryA.identity, absentCeiling.primaryB.identity, absentCeiling.tieBreaker.identity];
    expect(absentNodes.map((node) => Object.isFrozen(node)), "absent-ceiling parsed node is frozen").toEqual(absentNodes.map(() => true));
    const absentRate = absentCeiling.tieBreakBudget as { maxTieBreakRate: number };
    expect(() => { absentRate.maxTieBreakRate = 0.99; }).toThrow(TypeError);
  });

  it("tiebreak_partitions_bound_into_stub_and_config_digests", () => {
    const stubOf = (list: readonly string[]) => accepted(value({ judgeConfig: config({ tieBreakPartitions: list }) }));
    const dev = stubOf(["dev"]), devTest = stubOf(["dev", "test"]), all = stubOf(["dev", "eval-open", "test"]);
    expect(new Set([dev, devTest, all].map((s) => judgeConfigDigest(s.stub.judgeConfig))).size).toBe(3);
    expect(new Set([dev, devTest, all].map((s) => s.stubDigest)).size).toBe(3);
    expect(new Set([dev, devTest, all].map((s) => s.stub.judgeConfig.judgeConfigId))).toEqual(new Set(["cfg-1"]));
    const content = {
      primaryA: { provider: "mesh", seatId: "atlas-seat-1", identity: { model: "model-a", modelVersion: "va", promptDigest: D1, promptId: "rubric-1" } },
      primaryB: { provider: "mesh", seatId: "boreal-seat-1", identity: { model: "model-b", modelVersion: "vb", promptDigest: D1, promptId: "rubric-1" } },
      tieBreaker: { provider: "mesh", seatId: "cobalt-seat-1", identity: { model: "model-c", modelVersion: "vc", promptDigest: D1, promptId: "rubric-1" } },
      tieBreakBudget: { maxTieBreakRate: 0.25, maxTieBreakCalls: 8 },
      tieBreakPartitions: ["dev"], sealedMakerAllowlist: ["atlas", "boreal"],
    };
    expect(judgeConfigDigest(dev.stub.judgeConfig)).toBe(digestOfPreimage({ kind: "eval-judge-config/v1", ...content }));
    const stray = { ...dev.stub.judgeConfig, stray: 1 } as CardStubJudgeConfig;
    expect(judgeConfigDigest(stray)).toBe(judgeConfigDigest(dev.stub.judgeConfig));
    const expectedStub = {
      schema: "engram.eval.card-stub/v1", taskId: "task-office", cardVersion: "1.0.0",
      missionDigest: D_MISSION, fieldSchemaDigest: D_FIELD, claimLevel: "discovery",
      judgeConfig: { judgeConfigId: "cfg-1", ...content },
    };
    expect(dev.stubDigest).toBe(digestOfPreimage(expectedStub));
    expect(digestOfPreimage(dev.stub)).toBe(dev.stubDigest);
    expect(stubDigestOf(dev.stub)).toBe(dev.stubDigest);
    expect(stubDigestOf({ ...dev.stub, stray: 1 } as CardStub)).toBe(dev.stubDigest);
    expect(stubOf(["dev"]).stubDigest).toBe(dev.stubDigest);
    const noCalls = accepted(value({ judgeConfig: config({ tieBreakBudget: { maxTieBreakRate: 0.25 } }) }));
    const zeroCalls = accepted(value({ judgeConfig: config({ tieBreakBudget: { maxTieBreakRate: 0.25, maxTieBreakCalls: 0 } }) }));
    expect(digestOfPreimage(noCalls.stub)).toBe(noCalls.stubDigest);
    expect(noCalls.stubDigest).not.toBe(zeroCalls.stubDigest);
    expect(judgeConfigDigest(noCalls.stub.judgeConfig)).not.toBe(judgeConfigDigest(zeroCalls.stub.judgeConfig));
  });

  it("stub_digest_is_canonical_and_stamps_discovery", () => {
    const parsed = accepted(value());
    const stub = parsed.stub;
    expect(stub.claimLevel).toBe("discovery");
    expect(parsed.stubDigest).toMatch(/^[0-9a-f]{64}$/);
    for (const claimLevel of ["selection", "confirmation", "Discovery", undefined, null]) {
      expect(reasonOf(value({ claimLevel })), String(claimLevel)).toMatch(/claimLevel must be discovery/);
    }
    expect(reasonOf(value({ schema: "engram.eval.card-stub/v2" }))).toMatch(/schema/);
    expect(reasonOf(value({ taskId: " task-office" }))).toMatch(/taskId/);
    expect(reasonOf(value({ taskId: "" }))).toMatch(/taskId/);
    expect(reasonOf(value({ cardVersion: "" }))).toMatch(/cardVersion/);
    expect(reasonOf(value({ cardVersion: 1 }))).toMatch(/cardVersion/);
    expect(reasonOf(value({ missionDigest: "c".repeat(63) }))).toMatch(/missionDigest/);
    expect(reasonOf(value({ fieldSchemaDigest: "Z".repeat(64) }))).toMatch(/fieldSchemaDigest/);
    expect(reasonOf(value({ classes: [] }))).toMatch(/closed object/);
    const reordered = {
      claimLevel: "discovery", judgeConfig: config(), fieldSchemaDigest: D_FIELD, missionDigest: D_MISSION,
      cardVersion: "1.0.0", taskId: "task-office", schema: "engram.eval.card-stub/v1",
    };
    expect(accepted(reordered).stubDigest).toBe(parsed.stubDigest);
    expect(accepted(JSON.parse(canonicalBytes(stub))).stubDigest).toBe(parsed.stubDigest);
    expect(accepted(value({ taskId: "task-other" })).stubDigest).not.toBe(parsed.stubDigest);
    expect(accepted(value({ judgeConfig: config({ judgeConfigId: "cfg-2" }) })).stubDigest).not.toBe(parsed.stubDigest);
  });
});
