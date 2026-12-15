// RED `gate-pivot` ontology qualification (REVIEW-P8-fixr1 M2, m2): a codec
// earns its declared class on the ontology the corpus exercises, so a corpus
// that leaves a declared `R` id unexercised caps it and names the unproven ids;
// an id outside the documented inventory `R01` to `R28` is not an `R` id at all
// (NOTE-diagram-pivot.r2.md §2 and §6 P8 row, r3 guarantee 8).
import { describe, expect, it } from "vitest";
import { runGate } from "../../src/diagram-pivot/gate.js";
import { qualifyCodec } from "../../src/diagram-pivot/codec-registry.js";
import type { Refused } from "../../src/diagram-pivot/port.js";
import { corpus, subject } from "./gate-fixtures.js";
import { ROWS } from "./gate-file.js";
import { plant } from "./gate-plant.js";

const INVENTORY = Array.from({ length: 28 }, (_, index) => `R${String(index + 1).padStart(2, "0")}`);

function refused(result: unknown): Refused {
  expect(result).toMatchObject({ status: "refused" });
  return result as Refused;
}

describe("gate-pivot: the corpus must exercise the declared ontology (M2)", () => {
  it("caps a codec whose declared ids the corpus leaves unproven", () => {
    const planted = plant();
    const verdict = runGate(subject(planted.port, { ontology: [...ROWS, "R04"] }), corpus());
    expect(verdict.status).toBe("refused");
    expect(verdict.pivot).toBe("none");
    expect(verdict.directions).toEqual(["export"]);
    expect(verdict.cases.map((one) => one.status)).toEqual(["absent", "absent", "absent"]);
    expect(verdict.diagnostics).toHaveLength(1);
    expect(verdict.diagnostics[0]).toMatchObject({ kind: "refused", code: "codec-projection-incomplete", path: "ontology" });
    expect(verdict.diagnostics[0]?.message).toContain("R04");
    expect(verdict.diagnostics[0]?.message).not.toContain("R01");
    expect(planted.writes()).toBe(0);
  });

  it("publishes the class when the corpus exercises every declared id", () => {
    const verdict = runGate(subject(plant().port, { ontology: ["R02", "R01"] }), corpus({ rows: ["R01", "R02"] }));
    expect(verdict.status).toBe("ok");
    expect(verdict.pivot).toBe("full");
    expect(verdict.cases.map((one) => one.status)).toEqual(["passed", "passed", "passed"]);
  });

  it("names the unproven ids in code-point order, each once", () => {
    const verdict = runGate(subject(plant().port, { ontology: ["R05", "R04", "R05"] }), corpus({ rows: ["R06"] }));
    const incomplete = verdict.diagnostics.filter((one) => one.code === "codec-projection-incomplete");
    expect(incomplete).toHaveLength(1);
    expect(incomplete[0]?.message).toContain("R04, R05");
    expect(verdict.diagnostics.map((one) => one.code)).toEqual(["codec-projection-incomplete", "graph-codec-out-of-scope"]);
  });
});

describe("gate-pivot: qualification records the unproven ids (M2, m2)", () => {
  it("caps the record and publishes why, keeping its declared R ids", () => {
    const qualified = qualifyCodec(subject(plant().port, { ontology: [...ROWS, "R04"] }), corpus());
    expect(qualified).toMatchObject({ status: "ok", codec: { pivot: "none", directions: ["export"], ontology: [...ROWS, "R04"] } });
    if (qualified.status !== "ok") throw new Error("refused");
    expect(qualified.codec.cases.map((one) => one.status)).toEqual(["absent", "absent", "absent"]);
    expect(qualified.codec.diagnostics.map((one) => one.code)).toEqual(["codec-projection-incomplete"]);
    expect(qualified.codec.diagnostics[0]?.message).toContain("R04");
  });

  it("publishes no diagnostic for a codec its corpus proves whole", () => {
    const qualified = qualifyCodec(subject(plant().port), corpus());
    if (qualified.status !== "ok") throw new Error("refused");
    expect(qualified.codec.diagnostics).toEqual([]);
  });

  it("refuses an R id outside R01 to R28", () => {
    for (const row of ["R00", "R29", "R99"]) {
      const result = refused(qualifyCodec(subject(plant().port, { ontology: [row] }), corpus({ rows: [row] })));
      expect(result.diagnostics[0]?.code, row).toBe("codec-input-invalid");
      expect(result.diagnostics[0]?.message, row).toContain("R01");
    }
  });

  it("accepts the whole inventory, R01 to R28", () => {
    const qualified = qualifyCodec(subject(plant().port, { ontology: INVENTORY }), corpus({ rows: INVENTORY }));
    expect(qualified).toMatchObject({ status: "ok", codec: { pivot: "full", ontology: INVENTORY } });
    if (qualified.status !== "ok") throw new Error("refused");
    expect(qualified.codec.diagnostics).toEqual([]);
  });
});
