// RED `gate-pivot` (NOTE-diagram-pivot.r2.md §6 P8 row, r4 §7.4, r5 §8 level 1):
// G1 to G3 run on planted codecs. The gate proves the gate, never a codec.
import { describe, expect, it } from "vitest";
import { GATE_CASES, TAMPER_FAULTS, runGate } from "../../src/diagram-pivot/gate.js";
import type { GateVerdict } from "../../src/diagram-pivot/gate.js";
import { corpus, subject } from "./gate-fixtures.js";
import { MOVE, STATE, storedBody } from "./gate-file.js";
import { plant } from "./gate-plant.js";

function ok(verdict: GateVerdict): GateVerdict {
  expect(verdict.status, JSON.stringify(verdict.diagnostics)).toBe("ok");
  return verdict;
}

describe("gate-pivot: an exact codec (P8, RED 1)", () => {
  it("passes G1 to G3 and may declare pivot full", () => {
    const planted = plant();
    const verdict = ok(runGate(subject(planted.port), corpus()));
    expect(verdict.pivot).toBe("full");
    expect(verdict.directions).toEqual(["import", "export"]);
    expect(verdict.cases.map((entry) => [entry.case, entry.status])).toEqual([
      ["G1", "passed"],
      ["G2", "passed"],
      ["G3", "passed"],
    ]);
    expect(verdict.diagnostics).toEqual([]);
    expect(planted.writes()).toBe(1);
  });

  it("publishes the closed gate inventories", () => {
    expect([...GATE_CASES]).toEqual(["G1", "G2", "G3"]);
    expect([...TAMPER_FAULTS]).toEqual(["binding-removed", "carrier-stripped", "digest-altered"]);
    expect(Object.isFrozen(GATE_CASES)).toBe(true);
    expect(Object.isFrozen(TAMPER_FAULTS)).toBe(true);
  });

  it("runs G1 without state for full, so a codec needing one is capped (RED 3)", () => {
    const declaredFull = runGate(subject(plant({ needsState: true }).port, { pivot: "full" }), corpus({ state: STATE }));
    expect(declaredFull.status).toBe("refused");
    expect(declaredFull.pivot).toBe("none");
    expect(declaredFull.directions).toEqual(["export"]);
    expect(declaredFull.cases[0]).toMatchObject({ case: "G1", status: "failed" });
    expect(declaredFull.cases[0]?.diagnostics[0]?.code).toBe("codec-binding-missing");
    // The same codec declaring partial reads with its state, and passes.
    const declaredPartial = runGate(subject(plant({ needsState: true }).port, { pivot: "partial" }), corpus({ state: STATE }));
    expect(declaredPartial.status).toBe("ok");
    expect(declaredPartial.pivot).toBe("partial");
  });
});

describe("gate-pivot: G2 lists a scripted move, never applies it (RED 4)", () => {
  it("reports the move the tool made and holds no write path", () => {
    const planted = plant();
    const verdict = ok(runGate(subject(planted.port), corpus()));
    const g2 = verdict.cases[1]!;
    expect(g2.case).toBe("G2");
    expect(g2.changes).toEqual([MOVE]);
    expect(g2.changes?.[0]).toMatchObject({ kind: "moved", ref: "entity:alpha", after: { box: [30, 25, 100, 40] } });
    // Nothing was applied: the codec's own apply was never called, the writer
    // ran once, and the bytes it produced still hold the box engram wrote.
    expect(planted.applied()).toBe(0);
    expect(planted.writes()).toBe(1);
    expect(storedBody(planted.stored())?.boxes).toMatchObject({ [MOVE.key]: [10, 20, 100, 40] });
    // A closed result: a change list, no draft and no operation.
    expect(Object.keys(verdict).sort()).toEqual(["cases", "diagnostics", "directions", "pivot", "status"]);
    expect(Object.keys(g2).sort()).toEqual(["case", "changes", "diagnostics", "status"]);
  });
});

describe("gate-pivot: a codec with no return path (P8)", () => {
  it("proves nothing and stays export only, without a diagnostic", () => {
    const planted = plant();
    const verdict = ok(runGate(subject(planted.port, { pivot: "none", directions: ["export"] }), corpus()));
    expect(verdict.pivot).toBe("none");
    expect(verdict.directions).toEqual(["export"]);
    expect(verdict.cases.map((entry) => entry.status)).toEqual(["absent", "absent", "absent"]);
    expect(planted.writes()).toBe(0);
    expect(planted.reads()).toBe(0);
  });
});
