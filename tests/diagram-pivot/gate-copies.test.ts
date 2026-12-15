// RED `gate-pivot` returned state and hostile arrays (fixfinal family): the
// gate and the registry publish copies, never the codec-retained objects or
// the registry's own records by reference, and a hostile array method on an
// ontology, rows or directions list cannot pass validation.
import { describe, expect, it } from "vitest";
import { runGate } from "../../src/diagram-pivot/gate.js";
import { createQualificationRegistry, qualifyCodec } from "../../src/diagram-pivot/codec-registry.js";
import { checkedExport, checkedRead } from "../../src/diagram-pivot/gate-check.js";
import { CHANGE_LIST_FORMAT } from "../../src/diagram-pivot/codes.js";
import type { Change } from "../../src/diagram-pivot/port-change.js";
import { baseline, corpus, subject } from "./gate-fixtures.js";
import { EXACT, MOVE, ROWS } from "./gate-file.js";
import { plant } from "./gate-plant.js";

const DIAG = { kind: "unverified", code: "codec-carrier-mismatch", message: "planted", path: "file" } as const;

describe("gate-pivot: validated results are published as copies (r3 family)", () => {
  it("r3_returned_copies_checked_results copies changes, baselines and diagnostics", () => {
    const change = JSON.parse(JSON.stringify(MOVE)) as Change;
    const retainedBaseline = baseline();
    const retainedDiagnostics = [{ ...DIAG }];
    const checked = checkedRead({
      status: "clean",
      changeList: { format: CHANGE_LIST_FORMAT, codec: EXACT, baselines: [retainedBaseline], changes: [change] },
      diagnostics: retainedDiagnostics,
    });
    expect(checked.ok).toBe(true);
    if (!checked.ok) throw new Error("closed read refused");
    expect(checked.value.changes?.[0]).not.toBe(change);
    expect(checked.value.changes?.[0]).toEqual(MOVE);
    expect(checked.value.baselines?.[0]).not.toBe(retainedBaseline);
    expect(checked.value.diagnostics[0]).not.toBe(retainedDiagnostics[0]);
    expect(Object.isFrozen(change)).toBe(false);
    expect(Object.isFrozen(retainedDiagnostics[0])).toBe(false);
  });

  it("r3_returned_copies_checked_export copies a refused export's diagnostics", () => {
    const retained = [{ kind: "refused", code: "codec-strict", message: "planted", path: "file" }];
    const checked = checkedExport({ status: "refused", diagnostics: retained });
    expect(checked.ok).toBe(false);
    if (checked.ok) throw new Error("refused export accepted");
    expect(checked.diagnostics[0]).not.toBe(retained[0]);
    expect(Object.isFrozen(retained[0])).toBe(false);
  });

  it("r3_registry_returns_copies hands out copies, never the stored record", () => {
    const registry = createQualificationRegistry();
    const registered = registry.register(subject(plant().port), corpus());
    expect(registered.status).toBe("ok");
    const first = registry.resolve("fake-exact");
    const second = registry.resolve("fake-exact");
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok" || registered.status !== "ok") throw new Error("unqualified");
    expect(first.codec).not.toBe(second.codec);
    expect(first.codec).not.toBe(registered.codec);
    expect(first.codec.cases).not.toBe(second.codec.cases);
    expect(first.codec.cases[1]?.changes?.[0]).not.toBe(MOVE);
    expect(registry.list()[0]).not.toBe(first.codec);
    expect(first.codec).toEqual(second.codec);
  });
});

describe("gate-pivot: a hostile array method cannot forge a list (r3 family)", () => {
  it("r3_ontology_nonenum_every_registry refuses R99 behind a lying own every", () => {
    const ontology: unknown[] = ["R99"];
    Object.defineProperty(ontology, "every", { value: () => true });
    const result = qualifyCodec(subject(plant().port, { ontology: ontology as never }), corpus());
    expect(result.status).toBe("refused");
    if (result.status !== "refused") throw new Error("bogus ontology qualified");
    expect(result.diagnostics[0]?.code).toBe("codec-input-invalid");
  });

  it("r3_directions_nonenum_includes_gate grants no import through a lying own includes", () => {
    const directions: unknown[] = ["export"];
    Object.defineProperty(directions, "includes", { value: () => true });
    const verdict = runGate(subject(plant().port, { directions: directions as never }), corpus());
    expect(verdict.status).toBe("refused");
    expect(verdict.pivot).toBe("none");
    expect(verdict.directions).toEqual(["export"]);
  });

  it("r3_rows_nonenum_filter_gate proves no R id through a lying own filter", () => {
    const planted = plant();
    const rows: unknown[] = [...ROWS];
    Object.defineProperty(rows, "filter", { value: () => [...ROWS, "R04"] });
    const verdict = runGate(subject(planted.port, { ontology: [...ROWS, "R04"] }), corpus({ rows: rows as never }));
    expect(verdict.status).toBe("refused");
    expect(planted.writes()).toBe(0);
  });
});
