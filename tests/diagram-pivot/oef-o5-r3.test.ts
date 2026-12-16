// RED O5 review round 3 (final): witnesses for the two open r2 findings:
// - B2: G1 baseline digests must include stable pivot.source.documentId.
// - M3: OEF ontology witness predicates must independently pin expected
//   fixture-specific facts per row and reject consistent substitutions across
//   both projections (before and after export).
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runGate } from "../../src/diagram-pivot/gate.js";
import { OEF_COVERAGE_ENTRIES, checkOefWitnessPair, verifyOefCoverageGate, verifyOefWitness, type OefProjectionOk } from "../../src/diagram-pivot/oef/coverage-oef.js";
import { buildOefSyntheticCorpus, createOefGateSubject } from "../../src/diagram-pivot/oef/oef-gate.js";
import { OEF_GATE_SECTION, oefBaselinesOf } from "../../src/diagram-pivot/oef/oef-gate-port.js";
import { completeProjectionSnapshot, type OefProjectionSidecars } from "../../src/diagram-pivot/oef/oef-gate-witnesses.js";
import { projectOef } from "../../src/diagram-pivot/oef/oef-map.js";
import type { PivotDocument } from "../../src/diagram-pivot/contract-fields.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const enc = new TextEncoder();
const dec = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(b);
const loadWitnesses = (): Record<string, Uint8Array> =>
  Object.fromEntries(OEF_COVERAGE_ENTRIES.filter((e) => e.claimed && e.witness).map((e) => [e.witness!, new Uint8Array(readFileSync(resolve(ROOT, e.witness!)))]));
const okProj = (bytes: Uint8Array): OefProjectionOk => {
  const res = projectOef(bytes);
  expect(res.status).toBe("ok");
  return res as OefProjectionOk;
};
const subXml = (bytes: Uint8Array, from: string, to: string): Uint8Array => {
  const text = dec(bytes), next = text.replace(from, to);
  expect(next).not.toBe(text);
  return enc.encode(next);
};

describe("O5 review r3 witnesses (B2, M3)", () => {
  it("r3_b2_g1_includes_document_id_in_baseline_and_fails_on_drift", () => {
    const corpus = buildOefSyntheticCorpus();
    const env = (corpus.request.diagrams[OEF_GATE_SECTION] as { readonly envelope: OefProjectionSidecars & { readonly pivot: PivotDocument } }).envelope;
    const driftedPivot: PivotDocument = {
      ...env.pivot,
      source: { ...env.pivot.source, documentId: `${env.pivot.source.documentId}:drifted` },
    };

    const baseA = oefBaselinesOf(OEF_GATE_SECTION, env.pivot, env)[0]!;
    const baseB = oefBaselinesOf(OEF_GATE_SECTION, driftedPivot, env)[0]!;
    expect(baseB.semanticDigest).not.toBe(baseA.semanticDigest);
    expect(baseB.documentDigest).not.toBe(baseA.documentDigest);
    expect(baseB.semantic).not.toBe(baseA.semantic);
    expect(completeProjectionSnapshot(driftedPivot, env)).not.toBe(completeProjectionSnapshot(env.pivot, env));

    const subject = createOefGateSubject();
    const resBaselineDrift = runGate(subject, { ...corpus, baselines: [baseB] });
    expect(resBaselineDrift.cases[0]?.status).toBe("failed");

    const driftedImport = {
      ...subject,
      codec: {
        exportFiles: subject.codec.exportFiles,
        importFile: (input: Parameters<typeof subject.codec.importFile>[0]) => {
          const out = subject.codec.importFile(input);
          if (out.status !== "clean" || out.changeList === null) return out;
          return { ...out, changeList: { ...out.changeList, baselines: [baseB] } };
        },
      },
    };
    const resImportDrift = runGate(driftedImport, corpus);
    expect(resImportDrift.cases[0]?.status).toBe("failed");
  });

  it("r3_m3_witness_predicates_pin_expected_facts_and_reject_consistent_substitutions", () => {
    const witnesses = loadWitnesses();
    const pathOf = (row: string): string => `tests/diagram-pivot/fixtures/oef/coverage/${row.toLowerCase()}/model.oef`;

    const substitutions: readonly [string, string, string, string][] = [
      ["R05", "element-name", ">Zone<", ">Substituted<"],
      ["R05", "box-geometry", 'width="240"', 'width="241"'],
      ["R06", "customer-name", ">Customer<", ">Substituted<"],
      ["R06", "doc-text", "Primary actor label slot", "Substituted actor label slot"],
      ["R06", "relation-name", ">requests<", ">altered<"],
      ["R11", "element-name", ">Ledger<", ">Substituted<"],
      ["R11", "access-type", 'accessType="Read"', 'accessType="Write"'],
      ["R14", "shared-entity-name", ">Portal<", ">Substituted<"],
      ["R14", "view-name", ">Application View<", ">Altered View<"],
      ["R27", "element-name", ">Author<", ">Substituted<"],
      ["R27", "box-geometry", 'x="160"', 'x="161"'],
    ];

    for (const [row, label, from, to] of substitutions) {
      const mutated = subXml(witnesses[pathOf(row)]!, from, to);
      expect(verifyOefWitness(row, mutated).status, `${row}:${label}:roundtrip`).toBe("failed");
      const proj = okProj(mutated);
      expect(checkOefWitnessPair(row, proj, proj).status, `${row}:${label}:consistent-pair`).toBe("failed");
    }

    const tamperedR06 = { ...witnesses, [pathOf("R06")]: subXml(witnesses[pathOf("R06")]!, ">Customer<", ">Substituted<") };
    const gate = verifyOefCoverageGate(OEF_COVERAGE_ENTRIES, tamperedR06);
    expect(gate.status).toBe("failed");
    if (gate.status === "failed") expect(gate.faults.some((f) => f.includes("R06"))).toBe(true);
  });
});
