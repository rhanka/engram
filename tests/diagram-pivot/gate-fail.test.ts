// RED `gate-pivot`: G1 to G3 fail a writer that drops a type or a carrier, a
// reader that matches a tampered file, and a codec outside its own ontology
// (NOTE-diagram-pivot.r2.md §6 P8; r3 guarantee 8). Closed, total, ordered.
import { describe, expect, it } from "vitest";
import { runGate } from "../../src/diagram-pivot/gate.js";
import type { GateCodec } from "../../src/diagram-pivot/gate.js";
import { corpus, subject } from "./gate-fixtures.js";
import { plant } from "./gate-plant.js";

function codes(verdict: ReturnType<typeof runGate>): readonly string[] {
  return verdict.diagnostics.map((entry) => `${entry.path ?? ""}:${entry.code}`);
}

describe("gate-pivot: a writer that drops a fact (P8, RED 2)", () => {
  it("fails G1 on a dropped type and caps the codec at none, without import", () => {
    const verdict = runGate(subject(plant({ dropType: true }).port), corpus());
    expect(verdict.status).toBe("refused");
    expect(verdict.pivot).toBe("none");
    expect(verdict.directions).toEqual(["export"]);
    expect(verdict.cases[0]).toMatchObject({ case: "G1", status: "failed" });
    expect(codes(verdict)).toContain("baselines:codec-carrier-mismatch");
    // G2 and G3 still judge the bytes: the move is listed, the tamper refuses.
    expect(verdict.cases.slice(1).map((entry) => entry.status)).toEqual(["passed", "passed"]);
  });

  it("fails G1 on a dropped carrier, naming the codec's own refusal", () => {
    const verdict = runGate(subject(plant({ dropCarrier: true }).port), corpus());
    expect(verdict.status).toBe("refused");
    expect(verdict.pivot).toBe("none");
    expect(codes(verdict)).toContain("carrier:codec-carrier-missing");
  });
});

describe("gate-pivot: G3 refuses a silent match (P8)", () => {
  it("fails every planted fault when the reader answers clean", () => {
    const verdict = runGate(subject(plant({ blind: true }).port), corpus());
    expect(verdict.status).toBe("refused");
    expect(verdict.pivot).toBe("none");
    expect(verdict.cases[2]).toMatchObject({ case: "G3", status: "failed" });
    expect(codes(verdict)).toEqual([
      "tamper.binding-removed:codec-carrier-mismatch",
      "tamper.carrier-stripped:codec-carrier-mismatch",
      "tamper.digest-altered:codec-carrier-mismatch",
    ]);
  });
});

describe("gate-pivot: a codec outside its declared ontology (P8, RED 5)", () => {
  it("stops at the ontology, claims no case and stays export only", () => {
    const planted = plant();
    const verdict = runGate(subject(planted.port, { ontology: ["R01", "R02"] }), corpus());
    expect(verdict.status).toBe("refused");
    expect(verdict.pivot).toBe("none");
    expect(verdict.directions).toEqual(["export"]);
    expect(verdict.cases.map((entry) => entry.status)).toEqual(["absent", "absent", "absent"]);
    expect(verdict.diagnostics).toHaveLength(1);
    expect(verdict.diagnostics[0]).toMatchObject({ kind: "refused", code: "graph-codec-out-of-scope", path: "ontology" });
    expect(verdict.diagnostics[0]?.message).toContain("R03");
    expect(planted.writes()).toBe(0);
  });
});

describe("gate-pivot: closed results, no throw, deterministic order (RED 7)", () => {
  it("refuses a malformed gate input instead of throwing", () => {
    for (const [one, other] of [[undefined, undefined], [{}, {}], [null, null]] as const) {
      const verdict = runGate(one as never, other as never);
      expect(verdict.status).toBe("refused");
      expect(verdict.pivot).toBe("none");
      expect(verdict.directions).toEqual(["export"]);
      expect(verdict.diagnostics.length).toBeGreaterThan(0);
      expect(verdict.cases.map((entry) => entry.status)).toEqual(["absent", "absent", "absent"]);
    }
  });

  it("turns a throwing codec into a failed case", () => {
    for (const stage of ["export", "import"] as const) {
      const verdict = runGate(subject(plant({ throws: stage }).port), corpus());
      expect(verdict.status).toBe("refused");
      expect(verdict.cases[0]).toMatchObject({ case: "G1", status: "failed" });
      expect(verdict.cases[0]?.diagnostics[0]?.code).toBe("codec-input-invalid");
    }
  });

  it("sorts the diagnostics a refused export brings", () => {
    const shuffled: GateCodec = {
      exportFiles: () => ({
        status: "refused",
        diagnostics: [
          { kind: "refused", code: "codec-strict", message: "second", path: "b" },
          { kind: "refused", code: "codec-input-invalid", message: "first", path: "a" },
        ],
      }),
      importFile: () => {
        throw new Error("a refused export writes no bytes to read");
      },
    };
    const verdict = runGate(subject(shuffled), corpus());
    expect(verdict.cases[0]).toMatchObject({ case: "G1", status: "failed" });
    expect(codes(verdict)).toEqual(["a:codec-input-invalid", "b:codec-strict"]);
  });

  it("gives byte-equal verdicts on two runs, frozen, with an empty G1 list", () => {
    const first = runGate(subject(plant().port), corpus());
    const second = runGate(subject(plant().port), corpus());
    expect(first).toEqual(second);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.cases[0]?.changes).toEqual([]);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.cases[0])).toBe(true);
  });
});
