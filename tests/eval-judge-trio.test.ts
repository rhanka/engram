// EM-J1a3 (SPEC §5.1): 3-seat trio validation against the frozen production seat registry.
// The public validator takes no resolver; fixtures build their own registry with
// createTrioValidator. Production rows stay placeholder (model null) until D-A1.1 is pinned.
import { describe, expect, it } from "vitest";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { judgeKeyOf, validateJudgePair } from "../src/eval/judge-key.js";
import { validateJudgeTrio, type JudgeTrio } from "../src/eval/judge-trio.js";
import { createTrioValidator, PRODUCTION_SEAT_REGISTRY, type SeatRow } from "../src/eval/seat-registry.js";
import { makerMapDigest, makerMapVersion, makerOfSeat } from "../src/eval/maker-map.js";
import type { JudgeCiteUnit, JudgeIdentity, JudgeSeat } from "../src/eval/judge-types.js";

const D1 = "a".repeat(64);
const D2 = "b".repeat(64);
const id = (model: string, modelVersion: string | null): JudgeIdentity => ({ model, modelVersion, promptDigest: D1, promptId: "rubric-1" });
const A = id("model-a", "va"), B = id("model-b", "vb"), C = id("model-c", "vc");
const KEYED: JudgeIdentity = { model: "model-a", modelVersion: null, promptDigest: D1, promptId: "rubric-1" };
const row = (seatId: string, maker: string, model: string | null, modelVersion: string | null): SeatRow =>
  ({ provider: "mesh", seatId, maker, model, modelVersion });
const ROWS: readonly SeatRow[] = [
  row("atlas-seat-1", "atlas", "model-a", "va"), row("atlas-seat-2", "atlas", "model-c2", "vc2"),
  row("boreal-seat-1", "boreal", "model-b", "vb"), row("cobalt-seat-1", "cobalt", "model-c", "vc"),
];
const seat = (seatId: string, identity: JudgeIdentity): JudgeSeat => ({ provider: "mesh", seatId, identity });
const sA = () => seat("atlas-seat-1", A), sB = () => seat("boreal-seat-1", B), sC = () => seat("cobalt-seat-1", C);
const fixture = (rows: readonly SeatRow[] = ROWS) => createTrioValidator(rows);
const trio = (primaryA: JudgeSeat, primaryB: JudgeSeat, tieBreaker: JudgeSeat): JudgeTrio => ({ primaryA, primaryB, tieBreaker });
const unit = (): JudgeCiteUnit => ({ citationId: "cit-1", quote: "12 rue Exemple", sourceSha256: D2, value: "12 rue Exemple", fieldPath: "office.street" });

describe("eval judge trio (EM-J1a3, SPEC §5.1)", () => {
  it("trio_refuses_same_maker_within_primary_pair", () => {
    const sameMakerB = seat("atlas-seat-2", id("model-c2", "vc2"));
    const result = fixture()(trio(sA(), sameMakerB, sC()));
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/maker/);
    expect(fixture()(trio(sA(), sameMakerB, seat("boreal-seat-1", C))).ok).toBe(false);
    expect(validateJudgeTrio(trio(sA(), sameMakerB, sC())).ok).toBe(false);
  });

  it("trio_refuses_tiebreaker_sharing_a_primary_maker", () => {
    const tbAtlas = seat("atlas-seat-2", id("model-c2", "vc2"));
    expect(fixture()(trio(sA(), sB(), tbAtlas)).ok).toBe(false);
    expect(fixture()(trio(sA(), sB(), tbAtlas)).reason).toMatch(/maker/);
    const tbBoreal = seat("boreal-seat-1", C);
    expect(fixture()(trio(sA(), sB(), tbBoreal)).ok).toBe(false);
    expect(fixture()(trio(sA(), sB(), seat("atlas-seat-1", B))).reason).toBe("relabelled seat");
  });

  it("trio_refuses_duplicate_model_across_three_seats", () => {
    const shared = [row("atlas-seat-1", "atlas", "model-a", "va"), row("boreal-seat-1", "boreal", "model-b", "vb"),
      row("cobalt-seat-1", "cobalt", "model-a", "vdup")];
    const result = fixture(shared)(trio(sA(), sB(), seat("cobalt-seat-1", id("model-a", "vdup"))));
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/distinct models/);
    expect(new Set(shared.map((r) => r.maker)).size).toBe(3);
    expect(shared.map((r) => r.model)).toEqual(["model-a", "model-b", "model-a"]);
  });

  it("trio_refuses_unmapped_and_relabelled_seat", () => {
    const validate = fixture();
    const unmappedTb = seat("void-seat-9", C);
    expect(validate(trio(sA(), sB(), unmappedTb)).ok).toBe(false);
    expect(validate(trio(sA(), sB(), unmappedTb)).reason).toMatch(/unmapped/);
    expect(validate(trio(sA(), seat("void-seat-9", B), sC())).ok).toBe(false);
    expect(validate(trio(sA(), sB(), seat("atlas-seat-1", id("model-z", "va"))))).toEqual({ ok: false, reason: "relabelled seat" });
    const badDigest = { ...C, promptDigest: "zzz" };
    expect(validate(trio(sA(), sB(), seat("cobalt-seat-1", badDigest))).reason).toBe(validateJudgePair([badDigest, A]).reason);
    const forged = { ...C, maker: "cobalt" } as unknown as JudgeIdentity;
    expect(validate(trio(sA(), sB(), seat("cobalt-seat-1", forged))).reason).toBe("judge identity must be closed");
  });

  it("trio_accepts_three_distinct_makers", () => {
    const accepted = fixture()(trio(sA(), sB(), sC()));
    expect(accepted.ok).toBe(true);
    expect(accepted.reason).toBeUndefined();
    const production = validateJudgeTrio(trio(sA(), sB(), sC()));
    expect(production.ok).toBe(false);
    expect(production.reason).toMatch(/unpinned/);
  });

  it("trio_identity_guard_agrees_with_judge_key_pair_validation", () => {
    const validate = fixture();
    const refused: Array<[string, JudgeIdentity]> = [
      ["extra key", { ...C, maker: "cobalt" } as unknown as JudgeIdentity],
      ["missing modelVersion", { model: "model-c", promptDigest: D1 } as unknown as JudgeIdentity],
      ["padded model", { ...C, model: " model-c" }],
      ["blank model", { ...C, model: "   " }],
      ["bad digest", { ...C, promptDigest: "zzz" }],
      ["blank promptId", { ...C, promptId: "  " }],
      ["empty modelVersion", { ...C, modelVersion: "" }],
    ];
    for (const [label, identity] of refused) {
      const verdict = validate(trio(sA(), sB(), seat("cobalt-seat-1", identity)));
      expect(verdict.ok, label).toBe(false);
      expect(verdict.reason, label).toBe(validateJudgePair([identity, A]).reason);
    }
  });

  it("public_validator_has_no_resolver_parameter", () => {
    expect(validateJudgeTrio.length).toBe(1);
    const fixtureResolver = (): { maker: string; family: string } => ({ maker: "cobalt", family: "cobalt" });
    // @ts-expect-error EM-J1a3 removed the MakerOfSeat seam: the public validator takes one argument.
    expect(validateJudgeTrio(trio(sA(), sB(), sC()), fixtureResolver).ok).toBe(false);
    expect(fixture()(trio(sA(), sB(), sC())).ok).toBe(true);
  });

  it("judge_keys_unchanged_after_registry", () => {
    const golden = "c511213743a40936a4d6b91e92d86ad50763d751cfb0b8d743132e34eaa71812";
    expect(judgeKeyOf(unit(), KEYED)).toBe(golden);
    expect(judgeKeyOf(unit(), seat("void-seat-9", KEYED).identity)).toBe(golden);
    expect(makerOfSeat(seat("void-seat-9", KEYED))).toBeNull();
    expect(makerOfSeat(seat("atlas-seat-1", KEYED))?.maker).toBe("atlas");
    expect(PRODUCTION_SEAT_REGISTRY.map((r) => `${r.provider}/${r.seatId}`)).toEqual(["mesh/atlas-seat-1", "mesh/atlas-seat-2", "mesh/boreal-seat-1"]);
    expect(Object.keys(PRODUCTION_SEAT_REGISTRY[0]!).sort()).toEqual(["maker", "model", "modelVersion", "provider", "seatId"]);
  });

  it("maker_map_version_bump_changes_map_digest_not_judge_keys", () => {
    expect(makerMapVersion).toBe("em-j1.2");
    expect(makerMapVersion).not.toBe("em-j1.1");
    expect(makerMapDigest()).toBe("6c1c72ff39abaa1f3e4590a294e59f2ee3c9b606167221c6daf79e5b81a7e1dc");
    expect(makerMapDigest()).not.toBe("2436ead93020fdffd7891f393bb4c7d1bf30bb30e78e7b515cca922641cb0128");
    const entries = {
      "mesh/atlas-seat-1": { maker: "atlas", family: "atlas" },
      "mesh/atlas-seat-2": { maker: "atlas", family: "atlas" },
      "mesh/boreal-seat-1": { maker: "boreal", family: "boreal" },
    };
    expect(makerMapDigest()).toBe(digestOfPreimage({ version: makerMapVersion, entries }));
    const preimage = {
      kind: "citation-validator-judge/v1", citationId: "cit-1", quote: "12 rue Exemple",
      sourceSha256: D2, value: "12 rue Exemple", fieldPath: "office.street",
      judge: { model: "model-a", modelVersion: null, promptDigest: D1 },
    };
    expect(judgeKeyOf(unit(), KEYED)).toBe(digestOfPreimage(preimage));
    expect(judgeKeyOf(unit(), KEYED)).toBe("c511213743a40936a4d6b91e92d86ad50763d751cfb0b8d743132e34eaa71812");
  });
});
