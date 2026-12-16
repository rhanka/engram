// RED M6 review round 1 fixes: R1 the admitted-subset claim stays unasserted
// while any per-construct export proof is missing; R2 eligibility needs clean
// coverage and zero per-construct faults; R3 every metadata discriminator
// fails when its own distinguishing field is dropped; R4 the gate runs the
// bound corpus so binding-removed is exercised in G3; R6 coverage witness
// pairs pin the document header round trip.
import { describe, expect, it } from "vitest";
import { resolveSparxIds } from "../../src/diagram-pivot/sparx-ids.js";
import { TAMPER_FAULTS } from "../../src/diagram-pivot/gate.js";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { XMI_ARCHI_CLAIMED_ROWS, checkXmiWitnessPair } from "../../src/diagram-pivot/xmi/coverage-xmi.js";
import { headerOf } from "../../src/diagram-pivot/xmi/xmi-gate-snapshots.js";
import { XMI_CONSTRUCT_DISCRIMINATORS, runXmiExportDiscriminator } from "../../src/diagram-pivot/xmi/xmi-gate-discriminators.js";
import { runXmiSyntheticGate } from "../../src/diagram-pivot/xmi/xmi-gate.js";
import type { XmiGateProfile } from "../../src/diagram-pivot/xmi/xmi-gate.js";
import { defaultXmiWitnesses } from "../../src/diagram-pivot/xmi/xmi-gate-coverage-witnesses.js";
import { projectXmiArchi } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";

const PROFILES: readonly XmiGateProfile[] = ["archimate", "erd"];
const enc = new TextEncoder(), dec = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(b);
const VALID_EVIDENCE = { status: "externally-verified", digest: `sha256:${"0123456789abcdef".repeat(4)}`, verifier: "m6-test", acquired: "2026-01-01" };
const ARCHI = "tests/diagram-pivot/fixtures/xmi/archimate/coverage/";
const emptyState = () => { const r = resolveSparxIds({ expect: { codec: "xmi", version: "0.1.0" }, presented: [] }); if (r.status !== "ok") throw new Error("empty state refused"); return r.state; };
const discriminating = (id: string, from: string, to: string): readonly [string, (xml: string) => string] => [
  id, (xml) => { expect(xml, `${id}:mutation-applied`).toContain(from); return xml.replace(from, to); },
];

describe("M6 review r1 fixes (R1-R4, R6)", () => {
  it("fixr1_1_export_gaps_keep_the_admitted_subset_claim_unasserted", () => {
    const withEvidence = runXmiSyntheticGate({ schemaByteEvidence: VALID_EVIDENCE });
    for (const profile of PROFILES) {
      const side = withEvidence[profile];
      expect(side.inventoryStanding.status, profile).toBe("confirmed");
      expect(side.perConstruct.exportFaults.length, profile).toBeGreaterThan(0);
      expect(side.formatCoverage.status, profile).toBe("unasserted");
      if (side.formatCoverage.status === "unasserted") expect(side.formatCoverage.reasons, profile).toContain("per-construct-export-gap");
    }
    const shortExport = runXmiSyntheticGate({ schemaByteEvidence: VALID_EVIDENCE, faults: { dropExportDiscriminator: "ext.con" } });
    for (const profile of PROFILES) {
      const claim = shortExport[profile].formatCoverage;
      expect(claim.status, profile).toBe("unasserted");
      if (claim.status === "unasserted") expect(claim.reasons, profile).toContain("per-construct-export-gap");
    }
  });

  it("fixr1_2_eligibility_needs_clean_coverage_and_zero_per_construct_faults", () => {
    expect(runXmiSyntheticGate().eligibleForPromotion).toBe(false);
    const droppedImport = runXmiSyntheticGate({ schemaByteEvidence: VALID_EVIDENCE, faults: { dropImportDiscriminator: "xmi.root" } });
    expect(droppedImport.eligibleForPromotion).toBe(false);
    for (const profile of PROFILES) expect(droppedImport[profile].perConstruct.importFaults, profile).toContain("uncovered:xmi.root");
    const archi = defaultXmiWitnesses("archimate"), erd = defaultXmiWitnesses("erd");
    const extra = { ...archi, ...erd, [`${ARCHI}r01/model.xmi`]: archi[`${ARCHI}r05/model.xmi`]! };
    const unclaimed = runXmiSyntheticGate({ schemaByteEvidence: VALID_EVIDENCE, witnesses: extra });
    expect(unclaimed.archimate.coverageStatus).toBe("failed");
    expect(unclaimed.archimate.claimedOntologyRows).toEqual([...XMI_ARCHI_CLAIMED_ROWS]);
    expect(unclaimed.erd.coverageStatus).toBe("ok");
    expect(unclaimed.eligibleForPromotion).toBe(false);
  });

  it("fixr1_3_every_metadata_discriminator_discriminates_its_own_construct", () => {
    const state = emptyState(), kept: readonly [string, string, string][] = [
      ["uml.cmt", "<body>Note</body>", "<body>Other</body>"],
      ["uml.rule", ' kind="requirement"', ""],
      // M5c: the annotation, the constrained reference, the body language and
      // the specification body are now carried through the round trip, so
      // removing them from the input flips the proof on the output.
      ["uml.ann", `<ownedComment xmi:type="uml:Comment" xmi:id="CM1"><body>Note</body><annotatedElement xmi:idref="C1"/></ownedComment>`, ""],
      ["uml.conel", `<ownedRule xmi:type="uml:Constraint" xmi:id="R1" name="Rule"><constrainedElement xmi:idref="C1"/></ownedRule>`, ""],
      ["uml.body", 'xmi:id="CM1" xml:lang="en"', 'xmi:id="CM1" xml:lang="de"'],
      ["uml.spec", "<body>self.ok</body>", "<body>self.no</body>"],
    ];
    // After M5c one construct's own field is still dropped: the
    // OpaqueExpression language, which the pivot constraint cannot carry.
    for (const id of ["uml.lang"]) {
      expect(runXmiExportDiscriminator(XMI_CONSTRUCT_DISCRIMINATORS.find((d) => d.id === id)!, state), `${id}:dropped`).toBe(false);
    }
    for (const [id, from, to] of kept) {
      const one = XMI_CONSTRUCT_DISCRIMINATORS.find((d) => d.id === id)!, mutate = discriminating(id, from, to)[1];
      expect(runXmiExportDiscriminator(one, state), `${id}:positive`).toBe(true);
      expect(runXmiExportDiscriminator({ ...one, xml: enc.encode(mutate(dec(one.xml))) }, state), `${id}:negative`).toBe(false);
    }
  });

  it("fixr1_4_gate_runs_the_bound_corpus_so_binding_removed_is_exercised", () => {
    const clean = runXmiSyntheticGate();
    for (const profile of PROFILES) expect(clean[profile].gate.cases.map((c) => c.status), profile).toEqual(["passed", "passed", "passed"]);
    const blinded = runXmiSyntheticGate({ faults: { blindTamper: true } });
    for (const profile of PROFILES) {
      const g3 = blinded[profile].gate.cases.find((c) => c.case === "G3")!;
      expect(g3.status, profile).toBe("failed");
      const paths = g3.diagnostics.map((d) => d.path);
      for (const fault of TAMPER_FAULTS) expect(paths, `${profile}:${fault}`).toContain(`tamper.${fault}`);
    }
  });

  it("fixr1_6_coverage_witness_pairs_pin_the_tool_and_exporter_version", () => {
    const bytes = defaultXmiWitnesses("archimate")[`${ARCHI}r11/model.xmi`]!;
    const adm = admitXmi(bytes, { state: emptyState() });
    expect(adm.status).toBe("ok");
    if (adm.status !== "ok") return;
    const proj = projectXmiArchi(adm);
    expect(proj.status).toBe("ok");
    if (proj.status !== "ok") return;
    const header = headerOf(adm.root), pair = { projection: proj, holder: adm.holder, bindings: adm.bindings, tool: header.tool, exporterVersion: header.exporterVersion };
    expect(checkXmiWitnessPair("archimate", "R11", pair, pair).status).toBe("ok");
    expect(checkXmiWitnessPair("archimate", "R11", pair, { ...pair, tool: "OtherTool" }).status).toBe("failed");
    expect(checkXmiWitnessPair("archimate", "R11", pair, { ...pair, exporterVersion: "0.0.0" }).status).toBe("failed");
  });
});
