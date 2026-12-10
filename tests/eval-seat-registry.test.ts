// EM-J1a3 (SPEC §5.1; review A-M1, A.5 item 4): seat identity registry.
// A seat is valid only against a pinned row; fixtures build their own registry with
// createTrioValidator, so the frozen production registry is never weakened by a test seam.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateJudgeTrio } from "../src/eval/judge-trio.js";
import { createTrioValidator, PRODUCTION_SEAT_REGISTRY, type SeatRow } from "../src/eval/seat-registry.js";
import { makerOfSeat } from "../src/eval/maker-map.js";
import type { JudgeIdentity, JudgeSeat } from "../src/eval/judge-types.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const D1 = "a".repeat(64);
const id = (model: string, modelVersion: string | null): JudgeIdentity => ({ model, modelVersion, promptDigest: D1, promptId: "rubric-1" });
const seat = (seatId: string, identity: JudgeIdentity, provider = "mesh"): JudgeSeat => ({ provider, seatId, identity });
const row = (seatId: string, maker: string, model: string | null, modelVersion: string | null): SeatRow =>
  ({ provider: "mesh", seatId, maker, model, modelVersion });
const PINNED: readonly SeatRow[] = [
  row("atlas-seat-1", "atlas", "model-a", "va"), row("atlas-seat-2", "atlas", "model-c2", "vc2"),
  row("boreal-seat-1", "boreal", "model-b", "vb"), row("cobalt-seat-1", "cobalt", "model-c", "vc"),
];
const A = id("model-a", "va"), B = id("model-b", "vb"), C = id("model-c", "vc");
const trio = (primaryA: JudgeSeat, primaryB: JudgeSeat, tieBreaker: JudgeSeat) => ({ primaryA, primaryB, tieBreaker });
const sA = () => seat("atlas-seat-1", A), sB = () => seat("boreal-seat-1", B), sC = () => seat("cobalt-seat-1", C);
const srcTs = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const full = join(dir, entry.name);
  return entry.isDirectory() ? srcTs(full) : entry.name.endsWith(".ts") ? [full] : [];
});

describe("eval seat registry (EM-J1a3, SPEC §5.1)", () => {
  it("seat_with_other_model_than_pinned_is_refused", () => {
    const validate = createTrioValidator(PINNED);
    expect(validate(trio(sA(), sB(), sC()))).toEqual({ ok: true });
    const otherModel = seat("cobalt-seat-1", id("model-z", "vc"));
    expect(validate(trio(sA(), sB(), otherModel))).toEqual({ ok: false, reason: "relabelled seat" });
    const otherVersion = seat("cobalt-seat-1", id("model-c", "vc-other"));
    expect(validate(trio(sA(), sB(), otherVersion))).toEqual({ ok: false, reason: "relabelled seat" });
    const nullVersionSeat = seat("cobalt-seat-1", id("model-c", null));
    expect(validate(trio(sA(), sB(), nullVersionSeat)).reason).toBe("relabelled seat");
    const relabelledPrimary = seat("atlas-seat-1", id("model-a2", "va"));
    expect(validate(trio(relabelledPrimary, sB(), sC())).reason).toBe("relabelled seat");
  });

  it("placeholder_row_with_null_model_is_refused", () => {
    const validate = createTrioValidator(PRODUCTION_SEAT_REGISTRY);
    expect(PRODUCTION_SEAT_REGISTRY.map((r) => [r.model, r.modelVersion])).toEqual([[null, null], [null, null], [null, null]]);
    expect(validate(trio(sA(), sB(), sC()))).toEqual({ ok: false, reason: "unpinned seat row" });
    const halfPinned = [row("atlas-seat-1", "atlas", "model-a", null), ...PINNED.slice(1)];
    expect(createTrioValidator(halfPinned)(trio(sA(), sB(), sC()))).toEqual({ ok: false, reason: "unpinned seat row" });
    expect(validateJudgeTrio(trio(sA(), sB(), sC()))).toEqual({ ok: false, reason: "unpinned seat row" });
    expect(makerOfSeat(sA())?.maker).toBe("atlas");
  });

  it("production_registry_is_deep_frozen", () => {
    expect(Object.isFrozen(PRODUCTION_SEAT_REGISTRY)).toBe(true);
    for (const entry of PRODUCTION_SEAT_REGISTRY) expect(Object.isFrozen(entry)).toBe(true);
    expect(() => (PRODUCTION_SEAT_REGISTRY as SeatRow[]).push(row("void-seat-9", "void", null, null))).toThrow(TypeError);
    expect(() => { (PRODUCTION_SEAT_REGISTRY[0] as { model: string | null }).model = "model-a"; }).toThrow(TypeError);
    expect(PRODUCTION_SEAT_REGISTRY[0]!.model).toBeNull();
    expect(PRODUCTION_SEAT_REGISTRY).toHaveLength(3);
    const live = PINNED.map((entry) => ({ ...entry }));
    const validate = createTrioValidator(live);
    live.length = 0;
    expect(validate(trio(sA(), sB(), sC())).ok).toBe(true);
  });

  it("only_judge_trio_imports_create_trio_validator", () => {
    const files = srcTs(join(ROOT, "src"));
    expect(files.length).toBeGreaterThan(100);
    const naming = files.filter((f) => readFileSync(f, "utf8").includes("createTrioValidator")).map((f) => relative(ROOT, f)).sort();
    expect(naming).toEqual(["src/eval/judge-trio.ts", "src/eval/seat-registry.ts"]);
    expect(readFileSync(join(ROOT, "src/eval/judge-trio.ts"), "utf8")).toMatch(/import \{[^}]*createTrioValidator[^}]*\} from "\.\/seat-registry\.js"/);
  });
});
