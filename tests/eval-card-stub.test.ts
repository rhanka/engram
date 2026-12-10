// EM-M0 (SPEC §2 stub paragraph, §5.4, §9.3): engram.eval.card-stub/v1.
// Fixtures build their own parser with createCardStubParser + createTrioValidator (L01F style):
// the production parseCardStub binds the frozen production validateJudgeTrio and takes one
// argument, so no test seam can weaken the production rows (production seats are still unpinned).
import { describe, expect, it } from "vitest";
import { canonicalBytes, digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { createTrioValidator, type SeatRow } from "../src/eval/seat-registry.js";
import type { JudgeTrio } from "../src/eval/judge-trio.js";
import type { JudgeIdentity, JudgeSeat, Sha256Hex } from "../src/eval/judge-types.js";
import { createCardStubParser, isOpenPartition, judgeConfigDigest, OPEN_PARTITIONS, parseCardStub, SEALED_PARTITIONS, stubDigestOf,
  type CardStub, type CardStubJudgeConfig } from "../src/eval/task-card.js";

const D1 = "a".repeat(64);
const D_MISSION = "c".repeat(64);
const D_FIELD = "d".repeat(64);
const id = (model: string, modelVersion: string | null): JudgeIdentity => ({ model, modelVersion, promptDigest: D1, promptId: "rubric-1" });
const A = id("model-a", "va"), B = id("model-b", "vb"), C = id("model-c", "vc"), AUX = id("model-c2", "vc2");
const row = (seatId: string, maker: string, model: string | null, modelVersion: string | null): SeatRow =>
  ({ provider: "mesh", seatId, maker, model, modelVersion });
const ROWS: readonly SeatRow[] = [
  row("atlas-seat-1", "atlas", "model-a", "va"), row("atlas-seat-2", "atlas", "model-c2", "vc2"),
  row("boreal-seat-1", "boreal", "model-b", "vb"), row("cobalt-seat-1", "cobalt", "model-c", "vc"),
];
const seat = (seatId: string, identity: JudgeIdentity): JudgeSeat => ({ provider: "mesh", seatId, identity });
const sA = () => seat("atlas-seat-1", A), sB = () => seat("boreal-seat-1", B), sC = () => seat("cobalt-seat-1", C);
const sAux = () => seat("atlas-seat-2", AUX);
const trio = (primaryA: JudgeSeat, primaryB: JudgeSeat, tieBreaker: JudgeSeat): JudgeTrio => ({ primaryA, primaryB, tieBreaker });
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
const omit = (source: Record<string, unknown>, key: string): Record<string, unknown> => { const copy = { ...source }; delete copy[key]; return copy; };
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

describe("eval card stub (EM-M0, SPEC §2, §5.4, §9.3)", () => {
  it("stub_refuses_two_seat_or_shared_maker_trio", () => {
    expect(reasonOf(value({ judgeConfig: omit(CONFIG, "tieBreaker") }))).toMatch(/tieBreaker/);
    const validate = createTrioValidator(ROWS);
    const sharedMaker = trio(sA(), sAux(), sC());
    expect(validate(sharedMaker)).toEqual({ ok: false, reason: "judges must come from three different makers" });
    expect(reasonOf(value({ judgeConfig: config({ primaryB: sAux() }) }))).toBe(validate(sharedMaker).reason);
    expect(validate(trio(sA(), sA(), sC())).reason).toBe("duplicate seat");
    expect(reasonOf(value({ judgeConfig: config({ primaryB: sA() }) }))).toBe("duplicate seat");
    expect(reasonOf(value({ judgeConfig: config({ primaryB: { provider: "mesh", seatId: "boreal-seat-1" } }) }))).toMatch(/identity/);
    expect(parseCardStub.length).toBe(1);
    expect(reasonOf(value(), parseCardStub)).toMatch(/unpinned seat row/);
    expect(reasonOf(value({ judgeConfig: config({ tieBreaker: seat("void-seat-9", C) }) }))).toMatch(/unmapped/);
  });

  it("seat_identity_is_a_closed_identity_object", () => {
    const withIdentity = (identity: unknown) => value({ judgeConfig: config({ primaryA: { provider: "mesh", seatId: "atlas-seat-1", identity } }) });
    const closedIdentity = /primaryA\.identity must be a closed object/;
    expect(reasonOf(withIdentity({ ...A, stray: 1 }))).toMatch(closedIdentity);
    expect(reasonOf(withIdentity(null))).toMatch(closedIdentity);
    expect(reasonOf(withIdentity("model-a"))).toMatch(closedIdentity);
    expect(reasonOf(withIdentity({ model: A.model, modelVersion: A.modelVersion, promptId: A.promptId }))).toMatch(/64-hex promptDigest/);
    expect(reasonOf(withIdentity({ ...A, promptDigest: "not-a-digest" }))).toMatch(/64-hex promptDigest/);
    expect(reasonOf(withIdentity({ ...A, promptDigest: 123 }))).toMatch(/64-hex promptDigest/);
    expect(reasonOf(withIdentity({ ...A, promptId: "" }))).toMatch(/primaryA\.identity\.promptId must be a trimmed string/);
    expect(reasonOf(withIdentity({ ...A, promptId: undefined }))).toMatch(/primaryA\.identity\.promptId must be a trimmed string/);
    const bare = accepted(withIdentity({ model: "model-a", modelVersion: "va", promptDigest: D1 })).stub.judgeConfig.primaryA;
    expect(Object.hasOwn(bare.identity, "promptId")).toBe(false);
  });

  it("every_object_level_refuses_unknown_keys", () => {
    expect(reasonOf(value({ classes: [] }))).toMatch(/closed object/);
    expect(reasonOf(value({ judgeConfig: config({ stray: 1 }) }))).toMatch(/judgeConfig must be a closed object/);
    const seats: Record<string, JudgeSeat> = { primaryA: sA(), primaryB: sB(), tieBreaker: sC() };
    for (const [key, seated] of Object.entries(seats)) {
      expect(reasonOf(value({ judgeConfig: config({ [key]: { ...seated, stray: 1 } }) })), key).toMatch(new RegExp(`${key} seat must be a closed object`));
    }
    const strayIdentity = { ...sA(), identity: { ...A, stray: 1 } };
    expect(reasonOf(value({ judgeConfig: config({ primaryA: strayIdentity }) }))).toMatch(/primaryA\.identity must be a closed object/);
    const strayCalls = { maxTieBreakRate: 0.5, maxTieBreakCalls: undefined };
    expect(reasonOf(value({ judgeConfig: config({ tieBreakBudget: strayCalls }) }))).toMatch(/integer >= 0/);
  });

  it("parsed_stub_freezes_every_nested_node", () => {
    const judgeConfig = accepted(value()).stub.judgeConfig;
    const nodes = [judgeConfig, judgeConfig.tieBreakBudget, judgeConfig.tieBreakPartitions, judgeConfig.sealedMakerAllowlist,
      judgeConfig.primaryA, judgeConfig.primaryB, judgeConfig.tieBreaker, judgeConfig.primaryA.identity];
    expect(nodes.map((node) => Object.isFrozen(node)), "every parsed node is frozen").toEqual(nodes.map(() => true));
    const rate = judgeConfig.tieBreakBudget as { maxTieBreakRate: number };
    expect(() => { rate.maxTieBreakRate = 0.99; }).toThrow(TypeError);
    const mutableSeat = judgeConfig.primaryA as { seatId: string };
    expect(() => { mutableSeat.seatId = "atlas-seat-2"; }).toThrow(TypeError);
  });

  it("sealed_allowlist_accepts_empty_or_exact_primary_pair_only", () => {
    const empty = accepted(value({ judgeConfig: config({ sealedMakerAllowlist: [] }) }));
    expect(empty.stub.judgeConfig.sealedMakerAllowlist).toEqual([]);
    const sorted = accepted(value());
    expect(sorted.stub.judgeConfig.sealedMakerAllowlist).toEqual(["atlas", "boreal"]);
    const reversed = accepted(value({ judgeConfig: config({ sealedMakerAllowlist: ["boreal", "atlas"] }) }));
    expect(reversed.stub.judgeConfig.sealedMakerAllowlist).toEqual(["atlas", "boreal"]);
    expect(reversed.stubDigest).toBe(sorted.stubDigest);
    expect(reasonOf(value({ judgeConfig: config({ sealedMakerAllowlist: ["atlas"] }) }))).toMatch(/exactly the two primary makers/);
    const three = ["atlas", "boreal", "cobalt"];
    expect(reasonOf(value({ judgeConfig: config({ sealedMakerAllowlist: three }) }))).toMatch(/exactly the two primary makers/);
    expect(reasonOf(value({ judgeConfig: config({ sealedMakerAllowlist: ["atlas", "atlas"] }) }))).toMatch(/repeat a maker id/);
    expect(reasonOf(value({ judgeConfig: config({ sealedMakerAllowlist: ["atlas", "cobalt"] }) }))).toMatch(/maker\(primaryA\)/);
    expect(reasonOf(value({ judgeConfig: config({ sealedMakerAllowlist: ["atlas", " boreal"] }) }))).toMatch(/trimmed maker ids/);
    expect(reasonOf(value({ judgeConfig: config({ sealedMakerAllowlist: "atlas" }) }))).toMatch(/must be an array/);
    expect(reasonOf(value({ judgeConfig: omit(CONFIG, "sealedMakerAllowlist") }))).toMatch(/sealedMakerAllowlist/);
    const unmappedPrimary = config({ primaryA: sC(), tieBreaker: sA(), sealedMakerAllowlist: ["atlas", "boreal"] });
    expect(reasonOf(value({ judgeConfig: unmappedPrimary }))).toMatch(/mapped in maker-map/);
    const unmappedDisabled = config({ primaryA: sC(), tieBreaker: sA(), sealedMakerAllowlist: [] });
    expect(accepted(value({ judgeConfig: unmappedDisabled })).stub.judgeConfig.sealedMakerAllowlist).toEqual([]);
  });

  it("tiebreak_budget_validates_rate_and_integer_ceiling", () => {
    const budget = (input: unknown) => accepted(value({ judgeConfig: config({ tieBreakBudget: input }) })).stub.judgeConfig.tieBreakBudget;
    expect(budget({ maxTieBreakRate: 0 })).toEqual({ maxTieBreakRate: 0 });
    expect("maxTieBreakCalls" in budget({ maxTieBreakRate: 0 })).toBe(false);
    expect(budget({ maxTieBreakRate: 0.5, maxTieBreakCalls: 0 })).toEqual({ maxTieBreakRate: 0.5, maxTieBreakCalls: 0 });
    expect(budget({ maxTieBreakRate: 1, maxTieBreakCalls: 1_000_000 })).toEqual({ maxTieBreakRate: 1, maxTieBreakCalls: 1_000_000 });
    for (const rate of [-0.01, 1.000001, 2, Number.NaN, Number.POSITIVE_INFINITY, "0.5", null]) {
      expect(reasonOf(value({ judgeConfig: config({ tieBreakBudget: { maxTieBreakRate: rate } }) })), String(rate)).toMatch(/\[0, 1\]/);
    }
    expect(reasonOf(value({ judgeConfig: config({ tieBreakBudget: { maxTieBreakCalls: 8 } }) }))).toMatch(/closed object/);
    expect(reasonOf(value({ judgeConfig: config({ tieBreakBudget: { maxTieBreakRate: 0.5, cap: 2 } }) }))).toMatch(/closed object/);
    expect(reasonOf(value({ judgeConfig: config({ tieBreakBudget: 0.5 }) }))).toMatch(/closed object/);
    for (const calls of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "3", null]) {
      const input = { maxTieBreakRate: 0.5, maxTieBreakCalls: calls };
      expect(reasonOf(value({ judgeConfig: config({ tieBreakBudget: input }) })), String(calls)).toMatch(/integer >= 0/);
    }
  });

  it("tiebreak_partitions_required_subset_no_default", () => {
    const partitions = (input: unknown) => accepted(value({ judgeConfig: config({ tieBreakPartitions: input }) })).stub.judgeConfig.tieBreakPartitions;
    expect(reasonOf(value({ judgeConfig: omit(CONFIG, "tieBreakPartitions") }))).toMatch(/required/);
    expect(reasonOf(value({ judgeConfig: config({ tieBreakPartitions: undefined }) }))).toMatch(/required/);
    expect(reasonOf(value({ judgeConfig: config({ tieBreakPartitions: [] }) }))).toMatch(/non-empty/);
    expect(reasonOf(value({ judgeConfig: config({ tieBreakPartitions: ["dev", "dev"] }) }))).toMatch(/distinct/);
    expect(reasonOf(value({ judgeConfig: config({ tieBreakPartitions: ["test", "dev"] }) }))).toMatch(/sorted/);
    expect(reasonOf(value({ judgeConfig: config({ tieBreakPartitions: ["test", "eval-open"] }) }))).toMatch(/sorted/);
    expect(reasonOf(value({ judgeConfig: config({ tieBreakPartitions: ["dev", 3] }) }))).toMatch(/partition names/);
    expect(reasonOf(value({ judgeConfig: config({ tieBreakPartitions: ["prod"] }) }))).toMatch(/open partitions/);
    expect(partitions(["dev"])).toEqual(["dev"]);
    expect(partitions(["eval-open"])).toEqual(["eval-open"]);
    expect(partitions(["dev", "test"])).toEqual(["dev", "test"]);
    expect(partitions(["dev", "eval-open", "test"])).toEqual(["dev", "eval-open", "test"]);
    expect(partitions([...OPEN_PARTITIONS])).toEqual(["dev", "eval-open", "test"]);
    expect(Object.isFrozen(partitions(["dev"]))).toBe(true);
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

  it("stub_refuses_sealed_partitions", () => {
    const sealedLists = [["eval-sealed"], ["dev", "eval-sealed"], ["eval-sealed", "dev"], ["dev", "eval-sealed", "test"]];
    for (const list of sealedLists) {
      expect(reasonOf(value({ judgeConfig: config({ tieBreakPartitions: list }) })), JSON.stringify(list)).toMatch(/sealed partitions/);
    }
    expect(OPEN_PARTITIONS).toEqual(["dev", "eval-open", "test"]);
    expect(SEALED_PARTITIONS).toEqual(["eval-sealed"]);
    expect(OPEN_PARTITIONS.every((partition) => isOpenPartition(partition))).toBe(true);
    expect(SEALED_PARTITIONS.every((partition) => !isOpenPartition(partition))).toBe(true);
    expect(isOpenPartition("prod")).toBe(false);
    const open = accepted(value({ judgeConfig: config({ tieBreakPartitions: ["dev", "eval-open", "test"] }) })).stub;
    expect(open.judgeConfig.tieBreakPartitions.some((p) => (SEALED_PARTITIONS as readonly string[]).includes(p))).toBe(false);
  });
});
