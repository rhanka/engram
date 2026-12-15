// RED `gate-pivot` negative fixtures (REVIEW-P8-fixr1 m3): the dropped-fact
// fixture must drop a TYPE, not an entity; G1 must refuse a change list that is
// not empty; G2 must refuse a list other than the tool's; an isolated view loss
// caps the codec like a lost type does (NOTE-diagram-pivot.r2.md §6 P8 row).
import { describe, expect, it } from "vitest";
import { runGate } from "../../src/diagram-pivot/gate.js";
import type { GateVerdict } from "../../src/diagram-pivot/gate.js";
import { corpus, subject } from "./gate-fixtures.js";
import { DROPPED, MOVE, SEMANTIC, storedBody } from "./gate-file.js";
import { plant } from "./gate-plant.js";

function codes(verdict: GateVerdict): readonly string[] {
  return verdict.diagnostics.map((entry) => `${entry.path ?? ""}:${entry.code}`);
}

function ids(text: string, field: "entities" | "types"): readonly string[] {
  const parsed = JSON.parse(text) as Record<string, readonly { id: string }[] | undefined>;
  return (parsed[field] ?? []).map((one) => one.id);
}

describe("gate-pivot: the dropped fact is a type (m3)", () => {
  it("keeps both entities and loses one type, and G1 still refuses it", () => {
    const planted = plant({ dropType: true });
    const verdict = runGate(subject(planted.port), corpus());
    expect(verdict.cases[0]).toMatchObject({ case: "G1", status: "failed" });
    expect(codes(verdict)).toContain("baselines:codec-carrier-mismatch");
    expect(storedBody(planted.stored())?.semantic).toBe(DROPPED);
    expect(ids(DROPPED, "entities")).toEqual(["entity:alpha", "entity:beta"]);
    expect(ids(SEMANTIC, "types")).toEqual(["type:server", "type:store"]);
    expect(ids(DROPPED, "types")).toEqual(["type:server"]);
  });

  it("fails G1 on an isolated view loss, the semantic text kept", () => {
    const verdict = runGate(subject(plant({ dropView: true }).port), corpus());
    expect(verdict.status).toBe("refused");
    expect(verdict.pivot).toBe("none");
    expect(verdict.directions).toEqual(["export"]);
    expect(codes(verdict)).toContain("baselines:codec-carrier-mismatch");
  });
});

describe("gate-pivot: a change list the tool did not make (m3)", () => {
  it("fails G1 when an untouched file returns a change", () => {
    const verdict = runGate(subject(plant({ ghostChange: true }).port), corpus());
    expect(verdict.cases[0]).toMatchObject({ case: "G1", status: "failed" });
    expect(verdict.cases[0]?.changes).toEqual([MOVE]);
    expect(codes(verdict)).toContain("changes:codec-carrier-mismatch");
  });

  it("fails G2 when the list is not the one the tool made", () => {
    const verdict = runGate(subject(plant({ wrongList: true }).port), corpus());
    expect(verdict.cases[1]).toMatchObject({ case: "G2", status: "failed" });
    expect(verdict.cases[1]?.changes?.[0]).not.toEqual(MOVE);
    expect(codes(verdict)).toContain("changes:codec-carrier-mismatch");
    expect(verdict.cases[0]).toMatchObject({ case: "G1", status: "passed" });
  });
});
