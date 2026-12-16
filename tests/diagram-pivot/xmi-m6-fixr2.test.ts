// RED M6 review round 2 fixes: A a bound corpus that cannot be built refuses
// the gate (no silent fallback to the stateless read); B every metadata export
// discriminator decides on the round-tripped output only, so the constructs the
// M5 writer drops stay in exportFaults; C each clause of the eligibility
// predicate is required on its own, on a fixture with zero export faults.
import { describe, expect, it } from "vitest";
import { resolveSparxIds } from "../../src/diagram-pivot/sparx-ids.js";
import { XMI_CONSTRUCT_DISCRIMINATORS, runXmiExportDiscriminator } from "../../src/diagram-pivot/xmi/xmi-gate-discriminators.js";
import { createXmiSyntheticCorpus, runXmiSyntheticGate, xmiEligibleForPromotion } from "../../src/diagram-pivot/xmi/xmi-gate.js";
import type { XmiGateProfile } from "../../src/diagram-pivot/xmi/xmi-gate.js";

const PROFILES: readonly XmiGateProfile[] = ["archimate", "erd"];
const enc = new TextEncoder(), dec = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(b);
const VALID_EVIDENCE = { status: "externally-verified", digest: `sha256:${"0123456789abcdef".repeat(4)}`, verifier: "m6-test", acquired: "2026-01-01" };
const emptyState = () => { const r = resolveSparxIds({ expect: { codec: "xmi", version: "0.1.0" }, presented: [] }); if (r.status !== "ok") throw new Error("empty state refused"); return r.state; };
const caseOf = (id: string) => XMI_CONSTRUCT_DISCRIMINATORS.find((d) => d.id === id)!;
const refusingBound = (profile: XmiGateProfile) => createXmiSyntheticCorpus(profile, { xml: enc.encode("<bad/>") });

/** The constructs the writer still drops after M5c, in inventory order: the
 * OpaqueExpression language, which the pivot constraint cannot carry. */
const DROPPED = ["uml.lang"] as const;

describe("M6 review r2 fixes (A, B, C)", () => {
  it("fixr2_a_unbuildable_bound_corpus_refuses_the_gate", () => {
    const refused = runXmiSyntheticGate({ boundCorpus: refusingBound });
    expect(refused.eligibleForPromotion).toBe(false);
    for (const profile of PROFILES) {
      const side = refused[profile], g3 = side.gate.cases.find((c) => c.case === "G3")!;
      expect(side.gate.status, profile).toBe("refused");
      expect(g3.status, profile).toBe("failed");
      expect(g3.diagnostics.some((d) => (d.path ?? "").startsWith("bound-corpus")), `${profile}:names-the-failure`).toBe(true);
      expect(side.formatCoverage.status, profile).toBe("unasserted");
      if (side.formatCoverage.status === "unasserted") expect(side.formatCoverage.reasons, profile).toContain("gate-failed");
    }
  });

  it("fixr2_b_metadata_export_proof_reads_the_round_tripped_output_only", () => {
    const state = emptyState(), kept: readonly [string, string, string][] = [
      ["uml.cmt", "<body>Note</body>", "<body>Other</body>"],
      ["uml.rule", ' kind="requirement"', ""],
      [`uml.ann`, `<ownedComment xmi:type="uml:Comment" xmi:id="CM1"><body>Note</body><annotatedElement xmi:idref="C1"/></ownedComment>`, ""],
      [`uml.conel`, `<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="Rule"><constrainedElement xmi:idref="C1"/></ownedRule>`, ""],
      ["uml.body", 'xmi:id="CM1" xml:lang="en"', 'xmi:id="CM1" xml:lang="de"'],
      ["uml.spec", "<body>self.ok</body>", "<body>self.no</body>"],
    ];
    for (const id of DROPPED) expect(runXmiExportDiscriminator(caseOf(id), state), `${id}:dropped`).toBe(false);
    for (const [id, from, to] of kept) {
      const one = caseOf(id), xml = dec(one.xml);
      expect(runXmiExportDiscriminator(one, state), `${id}:positive`).toBe(true);
      expect(xml, `${id}:mutation-applied`).toContain(from);
      expect(runXmiExportDiscriminator({ ...one, xml: enc.encode(xml.replace(from, to)) }, state), `${id}:negative`).toBe(false);
    }
  });

  it("fixr2_b_export_faults_pin_every_construct_the_writer_still_drops", () => {
    const result = runXmiSyntheticGate({ schemaByteEvidence: VALID_EVIDENCE });
    const expected = DROPPED.map((id) => `uncovered:${id}`);
    expect(result.eligibleForPromotion).toBe(false);
    for (const profile of PROFILES) {
      expect(result[profile].perConstruct.exportFaults, profile).toEqual(expected);
      expect(result[profile].formatCoverage.status, profile).toBe("unasserted");
    }
  });

  it("fixr2_c_every_eligibility_clause_is_required_on_its_own", () => {
    const base = runXmiSyntheticGate({ schemaByteEvidence: VALID_EVIDENCE }).archimate;
    const counts = { inventoryCount: base.perConstruct.inventoryCount, importCaseCount: base.perConstruct.inventoryCount, exportCaseCount: base.perConstruct.inventoryCount };
    const clean = { ...base, coverageStatus: "ok" as const, perConstruct: { ...counts, importFaults: [], exportFaults: [] } };
    expect(xmiEligibleForPromotion(clean), "zero-fault-fixture").toBe(true);
    expect(xmiEligibleForPromotion({ ...clean, coverageStatus: "failed" }), "coverageStatus").toBe(false);
    expect(xmiEligibleForPromotion({ ...clean, perConstruct: { ...clean.perConstruct, importFaults: ["uncovered:xmi.root"] } }), "importFaults").toBe(false);
    expect(xmiEligibleForPromotion({ ...clean, perConstruct: { ...clean.perConstruct, exportFaults: ["uncovered:uml.gen"] } }), "exportFaults").toBe(false);
    expect(xmiEligibleForPromotion({ ...clean, gate: { ...clean.gate, status: "refused" } }), "gateStatus").toBe(false);
    expect(xmiEligibleForPromotion({ ...clean, claimedOntologyRows: clean.claimedOntologyRows.slice(1) }), "claimedRows").toBe(false);
  });
});
