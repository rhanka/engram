// RED O5: synthetic gate (G1-G3) and format-coverage claim (plan §0, §3.1, O5).
// Reuses the shared gate engine (runGate) and qualification registry.
// Both external proofs (O2 reconciliation record and O4 actual-schema-validation
// record) are absent in this environment, so a green synthetic gate asserts no
// completeness claim until both records are present and closed.
import { describe, expect, it } from "vitest";
import { qualifyCodec } from "../../src/diagram-pivot/codec-registry.js";
import { TAMPER_FAULTS } from "../../src/diagram-pivot/gate.js";
import { OEF_INVENTORY, OEF_INVENTORY_FORMAT, OEF_INVENTORY_PINS, coverageFaults } from "../../src/diagram-pivot/oef/oef-inventory.js";
import type { OefInventoryPins } from "../../src/diagram-pivot/oef/oef-inventory.js";
import { OEF_CLAIMED_ROWS } from "../../src/diagram-pivot/oef/coverage-oef.js";
import { OEF_VALIDATION_RECORD_FORMAT, buildOefBoundCorpus, buildOefSyntheticCorpus, createOefGateSubject, runOefSyntheticGate } from "../../src/diagram-pivot/oef/oef-gate.js";
import type { OefSchemaValidationRecord } from "../../src/diagram-pivot/oef/oef-gate.js";

const MEASURED_DIGEST = "9f".repeat(32);
const measuredPins: OefInventoryPins = { ...OEF_INVENTORY_PINS, schemaDigest: { algorithm: "sha256", value: MEASURED_DIGEST } };
const pinBlock = (pins: OefInventoryPins) => ({
  namespace: pins.namespace, schemaVersion: pins.schemaVersion,
  schemaDigest: { algorithm: "sha256" as const, value: pins.schemaDigest.value }, inventoryDigest: pins.inventoryDigest,
});
const validRecon = (pins: OefInventoryPins = measuredPins) => ({
  format: OEF_INVENTORY_FORMAT, pins: pinBlock(pins),
  schemaConstructs: OEF_INVENTORY.length, inventory: OEF_INVENTORY.length, missing: 0, extra: 0, outcome: "pass",
});
const validSchemaVal = (pins: OefInventoryPins = measuredPins, over: Partial<OefSchemaValidationRecord> = {}): OefSchemaValidationRecord => ({
  format: OEF_VALIDATION_RECORD_FORMAT, pins: pinBlock(pins), validatedExports: 2, passedExports: 2, schemaFiles: 3, outcome: "pass", ...over,
});

describe("oef synthetic gate and format-coverage claim (O5)", () => {
  it("passes G1, G2, and G3 on the synthetic corpus and qualifies at pivot full", () => {
    const result = runOefSyntheticGate();
    expect(result.gate.status, JSON.stringify(result.gate.diagnostics)).toBe("ok");
    expect(result.gate.pivot).toBe("full");
    expect(result.gate.directions).toEqual(["import", "export"]);
    expect(result.gate.cases.map((c) => [c.case, c.status])).toEqual([["G1", "passed"], ["G2", "passed"], ["G3", "passed"]]);
    expect(result.gate.cases[0]?.changes).toEqual([]);
    expect(result.gate.cases[1]?.changes?.length).toBeGreaterThan(0);

    const corpus = buildOefSyntheticCorpus();
    const scribbling = {
      changes: corpus.script!.changes,
      bytes: (written: Uint8Array): Uint8Array | undefined => { const edited = corpus.script!.bytes(written); written.fill(0); return edited; },
    };
    const isolated = runOefSyntheticGate({ script: scribbling });
    expect(isolated.gate.status).toBe("ok");
    expect(isolated.gate.cases.map((c) => c.status)).toEqual(["passed", "passed", "passed"]);

    const qualified = qualifyCodec(createOefGateSubject(), buildOefSyntheticCorpus());
    expect(qualified.status).toBe("ok");
    if (qualified.status === "ok") {
      expect(qualified.codec.pivot).toBe("full");
      expect(qualified.codec.directions).toEqual(["import", "export"]);
      expect(qualified.codec.ontology).toEqual([...OEF_CLAIMED_ROWS]);
    }
  });

  it("independent G2 failure: a planted byte-isolation fault alone fails G2 while G1 still passes", () => {
    const result = runOefSyntheticGate({ faults: { g2ByteIsolation: true } });
    expect(result.gate.status).toBe("refused");
    expect(result.gate.pivot).toBe("none");
    expect(result.gate.directions).toEqual(["export"]);
    expect(result.gate.cases.map((c) => [c.case, c.status])).toEqual([["G1", "passed"], ["G2", "failed"], ["G3", "passed"]]);
    expect(result.formatCoverage.status).toBe("unasserted");
  });

  it("independent G3 failure: a planted tamper alone is detected by G3, and blinding tamper fails G3 alone", () => {
    const subject = createOefGateSubject(), corpus = buildOefSyntheticCorpus();
    const exported = subject.codec.exportFiles(corpus.request);
    expect(exported.status).toBe("ok");
    if (exported.status !== "ok") return;
    const written = exported.files[0]!.bytes;
    for (const [fault, code] of [["carrier-stripped", "codec-carrier-missing"], ["digest-altered", "codec-carrier-mismatch"]] as const) {
      const tampered = corpus.tamper!(Uint8Array.from(written), fault);
      expect(tampered, fault).toBeInstanceOf(Uint8Array);
      const read = subject.codec.importFile({ codec: "oef", bytes: tampered! });
      expect(read.status, fault).toBe("unverified");
      expect(read.changeList, fault).toBeNull();
      expect(read.diagnostics.map((d) => d.code), fault).toContain(code);
    }
    expect(corpus.tamper!(Uint8Array.from(written), "binding-removed")).toBeUndefined();
    const bound = buildOefBoundCorpus();
    expect(bound.status).toBe("ok");
    if (bound.status === "ok") {
      const bSub = createOefGateSubject(), bExp = bSub.codec.exportFiles(bound.corpus.request);
      expect(bExp.status).toBe("ok");
      if (bExp.status === "ok") {
        for (const fault of TAMPER_FAULTS) {
          const tampered = bound.corpus.tamper!(Uint8Array.from(bExp.files[0]!.bytes), fault);
          expect(tampered, fault).toBeInstanceOf(Uint8Array);
          const read = bSub.codec.importFile({ codec: "oef", bytes: tampered!, state: bExp.state });
          expect(read.status, fault).toBe("unverified");
          expect(read.changeList, fault).toBeNull();
        }
      }
    }
    const blinded = runOefSyntheticGate({ faults: { blindTamper: true } });
    expect(blinded.gate.status).toBe("refused");
    expect(blinded.gate.pivot).toBe("none");
    expect(blinded.gate.cases.map((c) => [c.case, c.status])).toEqual([["G1", "passed"], ["G2", "passed"], ["G3", "failed"]]);
    expect(blinded.formatCoverage.status).toBe("unasserted");
  });

  it("leaves the coverage claim unasserted in this environment where O2 and O4 records are absent", () => {
    const result = runOefSyntheticGate();
    expect(result.gate.status).toBe("ok");
    expect(result.inventoryStanding.status).toBe("draft");
    expect(result.formatCoverage.status).toBe("unasserted");
    if (result.formatCoverage.status !== "unasserted") return;
    expect(result.formatCoverage.reasons).toContain("unmeasured:schemaDigest");
    expect(result.formatCoverage.reasons).toContain("missing-reconciliation-record");
    expect(result.formatCoverage.reasons).toContain("missing-actual-schema-validation-record");
  });

  it("fails the coverage claim on a missing reconciliation record even when G1-G3 and O4 validation pass", () => {
    const both = runOefSyntheticGate({ pins: measuredPins, reconciliation: validRecon(), schemaValidation: validSchemaVal() });
    expect(both.gate.status).toBe("ok");
    expect(both.formatCoverage.status).toBe("asserted");

    const noRecon = runOefSyntheticGate({ pins: measuredPins, schemaValidation: validSchemaVal() });
    expect(noRecon.gate.status).toBe("ok");
    expect(noRecon.formatCoverage.status).toBe("unasserted");
    if (noRecon.formatCoverage.status === "unasserted") expect(noRecon.formatCoverage.reasons).toContain("missing-reconciliation-record");
  });

  it("fails the coverage claim on a missing or draft actual-schema-validation record even when G1-G3 and O2 pass", () => {
    const bads = [undefined, { status: "draft", reason: "missing-validation-record" }, validSchemaVal(measuredPins, { outcome: "fail" }), validSchemaVal(measuredPins, { passedExports: 1 })];
    for (const schemaValidation of bads) {
      const res = runOefSyntheticGate({ pins: measuredPins, reconciliation: validRecon(), schemaValidation });
      expect(res.gate.status).toBe("ok");
      expect(res.formatCoverage.status).toBe("unasserted");
      if (res.formatCoverage.status === "unasserted") expect(res.formatCoverage.reasons.some((r) => r.includes("schema-validation"))).toBe(true);
    }
  });

  it("proves per-construct import and export case counts each equal the inventory count", () => {
    const result = runOefSyntheticGate();
    expect(result.perConstruct).toMatchObject({
      inventoryCount: OEF_INVENTORY.length, importCaseCount: OEF_INVENTORY.length, exportCaseCount: OEF_INVENTORY.length,
      importFaults: [], exportFaults: [],
    });
    const allIds = OEF_INVENTORY.map((e) => e.id);
    expect(coverageFaults(OEF_INVENTORY, allIds)).toEqual([]);
    const shortImport = runOefSyntheticGate({ pins: measuredPins, reconciliation: validRecon(), schemaValidation: validSchemaVal(), faults: { dropImportDiscriminator: OEF_INVENTORY[0]!.id } });
    expect(shortImport.formatCoverage.status).toBe("unasserted");
    expect(shortImport.perConstruct.importFaults).toEqual([`uncovered:${OEF_INVENTORY[0]!.id}`]);
    const shortExport = runOefSyntheticGate({ pins: measuredPins, reconciliation: validRecon(), schemaValidation: validSchemaVal(), faults: { dropExportDiscriminator: OEF_INVENTORY.at(-1)!.id } });
    expect(shortExport.formatCoverage.status).toBe("unasserted");
    expect(shortExport.perConstruct.exportFaults).toEqual([`uncovered:${OEF_INVENTORY.at(-1)!.id}`]);
  });
});
