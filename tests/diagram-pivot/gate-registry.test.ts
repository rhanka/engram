// RED `gate-pivot`, registration half (NOTE-diagram-pivot.r2.md §6 P8 row, r3
// guarantee 8): a codec the gate fails is registered as an export, with the `R`
// ids of its declared ontology; nothing publishes an import it did not prove.
import { describe, expect, it } from "vitest";
import { createQualificationRegistry, qualifyCodec } from "../../src/diagram-pivot/codec-registry.js";
import type { Refused } from "../../src/diagram-pivot/port.js";
import { corpus, subject } from "./gate-fixtures.js";
import { ROWS } from "./gate-file.js";
import { plant } from "./gate-plant.js";

function refused(result: unknown): Refused {
  expect(result).toMatchObject({ status: "refused" });
  return result as Refused;
}

describe("gate-pivot: qualified codecs (P8, RED 1)", () => {
  it("registers a codec the gate proved, with the R ids it declared", () => {
    const qualified = qualifyCodec(subject(plant().port), corpus());
    expect(qualified).toMatchObject({
      status: "ok",
      codec: { id: "fake-exact", pivot: "full", directions: ["import", "export"], ontology: [...ROWS] },
    });
    if (qualified.status !== "ok") throw new Error("refused");
    expect(qualified.codec.cases.map((entry) => entry.status)).toEqual(["passed", "passed", "passed"]);
    expect(Object.isFrozen(qualified.codec)).toBe(true);
  });
});

describe("gate-pivot: export-only registration (P8, RED 2 and 5)", () => {
  it("caps a codec that drops a type at pivot none, and drops its import", () => {
    const registry = createQualificationRegistry();
    const registered = registry.register(subject(plant({ dropType: true }).port), corpus());
    expect(registered).toMatchObject({
      status: "ok",
      codec: { pivot: "none", directions: ["export"], ontology: [...ROWS] },
    });
  });

  it("registers a codec outside its ontology as an export, keeping its R ids", () => {
    const registered = qualifyCodec(subject(plant().port, { ontology: ["R07", "R11"] }), corpus());
    expect(registered).toMatchObject({
      status: "ok",
      codec: { pivot: "none", directions: ["export"], ontology: ["R07", "R11"] },
    });
    if (registered.status !== "ok") throw new Error("refused");
    expect(registered.codec.cases.map((entry) => entry.status)).toEqual(["absent", "absent", "absent"]);
  });
});

describe("gate-pivot: the qualification registry (P8, RED 7)", () => {
  it("refuses a duplicate id and keeps the first record", () => {
    const registry = createQualificationRegistry();
    expect(registry.register(subject(plant().port), corpus())).toMatchObject({ status: "ok" });
    const duplicate = registry.register(subject(plant({ dropType: true }).port), corpus());
    expect(refused(duplicate).diagnostics[0]?.code).toBe("codec-duplicate");
    expect(registry.list().map((entry) => entry.pivot)).toEqual(["full"]);
  });

  it("refuses an unknown id by name and lists in code-point order", () => {
    const registry = createQualificationRegistry();
    expect(refused(registry.resolve("unknown-codec")).diagnostics[0]?.code).toBe("codec-unknown");
    registry.register(subject(plant().port, { id: "zeta" }), corpus());
    registry.register(subject(plant().port, { id: "alpha" }), corpus());
    expect(registry.list().map((entry) => entry.id)).toEqual(["alpha", "zeta"]);
    expect(Object.isFrozen(registry.list())).toBe(true);
    expect(registry.resolve("alpha")).toMatchObject({ status: "ok", codec: { id: "alpha" } });
  });

  it("refuses an ontology that is not a list of R ids, without throwing", () => {
    for (const ontology of [[], ["r01"], ["R1"], ["R01", "R01X"], ["R01", 3]] as const) {
      const result = qualifyCodec(subject(plant().port, { ontology: ontology as never }), corpus());
      expect(refused(result).diagnostics[0]?.code, JSON.stringify(ontology)).toBe("codec-input-invalid");
    }
    expect(refused(qualifyCodec(undefined as never, undefined as never)).diagnostics[0]?.code).toBe("codec-input-invalid");
  });
});
