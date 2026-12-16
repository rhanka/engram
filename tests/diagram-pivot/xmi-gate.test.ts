// RED M6: XMI synthetic gate (G1-G3, both profiles) and admitted-subset claim
// (plan §0, §3.2, §3.3, M6). Reuses the shared gate engine (runGate). The codec
// becomes eligible for promotion on the synthetic gate and promotes nothing:
// the registered descriptor stays at pivot none until M7.
import { describe, expect, it } from "vitest";
import { qualifyCodec } from "../../src/diagram-pivot/codec-registry.js";
import { TAMPER_FAULTS, runGate } from "../../src/diagram-pivot/gate.js";
import { XMI_DESCRIPTOR } from "../../src/diagram-pivot/sparx-descriptors.js";
import { XMI_ADMITTED_CONSTRUCTS, XMI_INVENTORY_PINS } from "../../src/diagram-pivot/xmi/xmi-inventory.js";
import { XMI_ARCHI_CLAIMED_ROWS, XMI_ERD_CLAIMED_ROWS } from "../../src/diagram-pivot/xmi/coverage-xmi.js";
import { buildXmiBoundCorpus, buildXmiSyntheticCorpus, createXmiGateSubject, runXmiSyntheticGate } from "../../src/diagram-pivot/xmi/xmi-gate.js";
import type { XmiGateProfile } from "../../src/diagram-pivot/xmi/xmi-gate.js";

const PROFILES: readonly XmiGateProfile[] = ["archimate", "erd"];
const VALID_EVIDENCE = { status: "externally-verified", digest: `sha256:${"0123456789abcdef".repeat(4)}`, verifier: "m6-test", acquired: "2026-01-01" };

describe("xmi synthetic gate and admitted-subset claim (M6)", () => {
  it("passes G1, G2, and G3 for both profiles while staying ineligible on the open export gaps, promoting nothing", () => {
    const before = XMI_DESCRIPTOR.pivot;
    const result = runXmiSyntheticGate();
    expect(result.descriptorPivot).toBe("none");
    expect(XMI_DESCRIPTOR.pivot).toBe(before);
    expect(XMI_DESCRIPTOR.pivot).toBe("none");
    // The M5 writer gaps (uml.gen, uml.lit) still leave per-construct export
    // faults on this branch, so the synthetic gate is not eligible yet.
    expect(result.eligibleForPromotion).toBe(false);
    for (const profile of PROFILES) {
      const side = result[profile];
      expect(side.gate.status, profile).toBe("ok");
      expect(side.gate.directions, profile).toEqual(["import", "export"]);
      expect(side.gate.cases.map((c) => [c.case, c.status]), profile).toEqual([["G1", "passed"], ["G2", "passed"], ["G3", "passed"]]);
      expect(side.gate.cases[0]?.changes, profile).toEqual([]);
      expect(side.gate.cases[1]?.changes?.length, profile).toBeGreaterThan(0);
    }
    expect(result.archimate.claimedOntologyRows).toEqual([...XMI_ARCHI_CLAIMED_ROWS]);
    expect(result.erd.claimedOntologyRows).toEqual([...XMI_ERD_CLAIMED_ROWS]);
    for (const profile of PROFILES) {
      const corpus = buildXmiSyntheticCorpus(profile);
      const scribbling = { changes: corpus.script!.changes, bytes: (written: Uint8Array): Uint8Array | undefined => { const edited = corpus.script!.bytes(written); written.fill(0); return edited; } };
      const isolated = runGate(createXmiGateSubject(profile), { ...corpus, script: scribbling });
      expect(isolated.cases.map((c) => c.status), profile).toEqual(["passed", "passed", "passed"]);
    }
    const qualified = qualifyCodec(createXmiGateSubject("archimate"), buildXmiSyntheticCorpus("archimate"));
    expect(qualified.status).toBe("ok");
    if (qualified.status === "ok") expect(qualified.codec.ontology).toEqual([...XMI_ARCHI_CLAIMED_ROWS]);
    expect(XMI_DESCRIPTOR.pivot).toBe("none");
  });

  it("independent G2 failure: a planted byte-isolation fault alone fails G2 while G1 still passes", () => {
    const result = runXmiSyntheticGate({ faults: { g2ByteIsolation: true } });
    expect(result.eligibleForPromotion).toBe(false);
    for (const profile of PROFILES) {
      const side = result[profile];
      expect(side.gate.status, profile).toBe("refused");
      expect(side.gate.pivot, profile).toBe("none");
      expect(side.gate.directions, profile).toEqual(["export"]);
      expect(side.gate.cases.map((c) => [c.case, c.status]), profile).toEqual([["G1", "passed"], ["G2", "failed"], ["G3", "passed"]]);
      expect(side.formatCoverage.status, profile).toBe("unasserted");
    }
  });

  it("independent G3 failure: a planted tamper alone is detected by G3, and blinding tamper fails G3 alone", () => {
    for (const profile of PROFILES) {
      const subject = createXmiGateSubject(profile), corpus = buildXmiSyntheticCorpus(profile);
      const exported = subject.codec.exportFiles(corpus.request);
      expect(exported.status, profile).toBe("ok");
      if (exported.status !== "ok") continue;
      const written = exported.files[0]!.bytes;
      for (const [fault, code] of [["carrier-stripped", "codec-carrier-missing"], ["digest-altered", "codec-carrier-mismatch"]] as const) {
        const tampered = corpus.tamper!(Uint8Array.from(written), fault);
        expect(tampered, `${profile}:${fault}`).toBeInstanceOf(Uint8Array);
        const read = subject.codec.importFile({ codec: "xmi", bytes: tampered! });
        expect(read.status, `${profile}:${fault}`).toBe("unverified");
        expect(read.changeList, `${profile}:${fault}`).toBeNull();
        expect(read.diagnostics.map((d) => d.code), `${profile}:${fault}`).toContain(code);
      }
      expect(corpus.tamper!(Uint8Array.from(written), "binding-removed"), profile).toBeUndefined();
      const bound = buildXmiBoundCorpus(profile);
      expect(bound.status, profile).toBe("ok");
      if (bound.status !== "ok") continue;
      expect(runGate(createXmiGateSubject(profile), bound.corpus).cases.map((c) => c.status), profile).toEqual(["passed", "passed", "passed"]);
      const bSub = createXmiGateSubject(profile), bExp = bSub.codec.exportFiles(bound.corpus.request);
      expect(bExp.status, profile).toBe("ok");
      if (bExp.status !== "ok") continue;
      for (const fault of TAMPER_FAULTS) {
        const tampered = bound.corpus.tamper!(Uint8Array.from(bExp.files[0]!.bytes), fault);
        expect(tampered, `${profile}:${fault}`).toBeInstanceOf(Uint8Array);
        const read = bSub.codec.importFile({ codec: "xmi", bytes: tampered!, state: bExp.state });
        expect(read.status, `${profile}:${fault}`).toBe("unverified");
        expect(read.changeList, `${profile}:${fault}`).toBeNull();
      }
    }
    const blinded = runXmiSyntheticGate({ faults: { blindTamper: true } });
    expect(blinded.eligibleForPromotion).toBe(false);
    for (const profile of PROFILES) {
      expect(blinded[profile].gate.cases.map((c) => [c.case, c.status]), profile).toEqual([["G1", "passed"], ["G2", "passed"], ["G3", "failed"]]);
      expect(blinded[profile].formatCoverage.status, profile).toBe("unasserted");
    }
  });

  it("leaves the admitted-subset claim unasserted while schema-byte evidence is absent", () => {
    const result = runXmiSyntheticGate();
    for (const profile of PROFILES) {
      const side = result[profile];
      expect(side.gate.status, profile).toBe("ok");
      expect(side.inventoryStanding.status, profile).toBe("draft");
      expect(side.formatCoverage.status, profile).toBe("unasserted");
      if (side.formatCoverage.status === "unasserted") expect(side.formatCoverage.reasons, profile).toContain("missing-schema-byte-evidence");
    }
  });

  it("keeps the admitted-subset claim unasserted on the open export gaps even with valid schema-byte evidence", () => {
    const both = runXmiSyntheticGate({ schemaByteEvidence: VALID_EVIDENCE });
    for (const profile of PROFILES) {
      expect(both[profile].gate.status, profile).toBe("ok");
      expect(both[profile].inventoryStanding.status, profile).toBe("confirmed");
      expect(both[profile].formatCoverage.status, profile).toBe("unasserted");
      if (both[profile].formatCoverage.status === "unasserted") expect(both[profile].formatCoverage.reasons, profile).toContain("per-construct-export-gap");
    }
    const bads = [undefined, { status: "absent" }, { status: "draft" }, { status: "externally-verified", digest: XMI_INVENTORY_PINS.descriptorDigest, verifier: "m6-test", acquired: "2026-01-01" }, { status: "externally-verified", digest: VALID_EVIDENCE.digest, acquired: "2026-01-01" }, { status: "absent", digest: VALID_EVIDENCE.digest }];
    for (const schemaByteEvidence of bads) {
      const res = runXmiSyntheticGate({ schemaByteEvidence });
      for (const profile of PROFILES) {
        expect(res[profile].gate.status, profile).toBe("ok");
        expect(res[profile].formatCoverage.status, profile).toBe("unasserted");
        if (res[profile].formatCoverage.status === "unasserted") expect(res[profile].formatCoverage.reasons.some((r) => r.includes("schema-byte")), profile).toBe(true);
      }
    }
  });

  it("proves per-construct import and export case count equals the inventory count", () => {
    const result = runXmiSyntheticGate();
    // After M5c three constructs' own fields are still dropped: the annotation
    // and constrained-element references, which the pivot does not carry (the
    // writer no longer invents them from ownership), and the OpaqueExpression
    // language, which the pivot constraint cannot carry.
    const dropped = ["uml.ann", "uml.conel", "uml.lang"];
    for (const profile of PROFILES) {
      expect(result[profile].perConstruct, profile).toMatchObject({
        inventoryCount: XMI_ADMITTED_CONSTRUCTS.length, importCaseCount: XMI_ADMITTED_CONSTRUCTS.length, importFaults: [], exportCaseCount: XMI_ADMITTED_CONSTRUCTS.length - dropped.length,
      });
      expect(result[profile].perConstruct.exportCaseCount + result[profile].perConstruct.exportFaults.length, profile).toBe(XMI_ADMITTED_CONSTRUCTS.length);
      expect(result[profile].perConstruct.exportFaults, profile).toEqual(dropped.map((id) => `uncovered:${id}`));
    }
    const shortImport = runXmiSyntheticGate({ schemaByteEvidence: VALID_EVIDENCE, faults: { dropImportDiscriminator: XMI_ADMITTED_CONSTRUCTS[0]!.id } });
    for (const profile of PROFILES) {
      expect(shortImport[profile].formatCoverage.status, profile).toBe("unasserted");
      expect(shortImport[profile].perConstruct.importFaults, profile).toEqual([`uncovered:${XMI_ADMITTED_CONSTRUCTS[0]!.id}`]);
    }
    const shortExport = runXmiSyntheticGate({ faults: { dropExportDiscriminator: XMI_ADMITTED_CONSTRUCTS.at(-1)!.id } });
    expect(shortExport.archimate.perConstruct.exportFaults).toContain(`uncovered:${XMI_ADMITTED_CONSTRUCTS.at(-1)!.id}`);
  });
});
