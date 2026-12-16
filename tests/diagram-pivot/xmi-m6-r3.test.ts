// RED M6 review round 3 (applied up front): witnesses for the two late O5
// findings — B2: G1 baseline digests must include the stable document header
// (tool and exporter version); M3: ontology witness predicates must
// independently pin expected fixture-specific facts per row and profile and
// reject consistent substitutions across both projections (before and after
// export), including through the coverage gate.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runGate } from "../../src/diagram-pivot/gate.js";
import { resolveSparxIds } from "../../src/diagram-pivot/sparx-ids.js";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { projectXmiErd } from "../../src/diagram-pivot/xmi/xmi-map-erd.js";
import { XMI_ARCHI_COVERAGE_ENTRIES, XMI_ERD_COVERAGE_ENTRIES, checkXmiWitnessPair, verifyXmiCoverageGate, verifyXmiWitness, type XmiWitnessPairInput } from "../../src/diagram-pivot/xmi/coverage-xmi.js";
import { buildXmiSyntheticCorpus, createXmiGateSubject } from "../../src/diagram-pivot/xmi/xmi-gate.js";
import { xmiBaselinesOf, xmiGateSection } from "../../src/diagram-pivot/xmi/xmi-gate-port.js";
import { completeXmiSnapshot } from "../../src/diagram-pivot/xmi/xmi-gate-snapshots.js";
import { defaultXmiWitnesses } from "../../src/diagram-pivot/xmi/xmi-gate-coverage-witnesses.js";
import type { XmiGateProfile } from "../../src/diagram-pivot/xmi/xmi-gate.js";
import type { XmiGateEnvelope } from "../../src/diagram-pivot/xmi/xmi-gate-corpus.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const enc = new TextEncoder();
const dec = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(b);
const loadWitnesses = (profile: XmiGateProfile): Record<string, Uint8Array> => {
  const entries = profile === "archimate" ? XMI_ARCHI_COVERAGE_ENTRIES : XMI_ERD_COVERAGE_ENTRIES;
  return Object.fromEntries(entries.filter((e) => e.claimed && e.witness).map((e) => [e.witness!, new Uint8Array(readFileSync(resolve(ROOT, e.witness!)))]));
};
const emptyState = () => { const r = resolveSparxIds({ expect: { codec: "xmi", version: "0.1.0" }, presented: [] }); if (r.status !== "ok") throw new Error("empty state refused"); return r.state; };
function pairOf(profile: XmiGateProfile, bytes: Uint8Array): XmiWitnessPairInput {
  const adm = admitXmi(bytes, { state: emptyState() });
  expect(adm.status).toBe("ok");
  if (adm.status !== "ok") throw new Error("admission refused");
  const proj = profile === "archimate" ? projectXmiArchi(adm) : projectXmiErd(adm);
  expect(proj.status).toBe("ok");
  if (proj.status !== "ok") throw new Error("projection refused");
  return { projection: proj, holder: adm.holder, bindings: adm.bindings };
}
const subXml = (bytes: Uint8Array, from: string, to: string): Uint8Array => {
  const text = dec(bytes), next = text.replace(from, to);
  expect(next).not.toBe(text);
  return enc.encode(next);
};

describe("M6 r3 witnesses (B2, M3)", () => {
  it("r3_b2_g1_includes_document_header_in_baseline_and_fails_on_drift", () => {
    for (const profile of ["archimate", "erd"] as const) {
      const corpus = buildXmiSyntheticCorpus(profile), section = xmiGateSection(profile);
      const env = (corpus.request.diagrams[section] as { readonly envelope: XmiGateEnvelope }).envelope;
      const drifted: XmiGateEnvelope = { ...env, exporterVersion: "0.0-drifted" };
      const baseA = xmiBaselinesOf(section, env)[0]!, baseB = xmiBaselinesOf(section, drifted)[0]!;
      expect(baseB.semanticDigest, profile).not.toBe(baseA.semanticDigest);
      expect(baseB.documentDigest, profile).not.toBe(baseA.documentDigest);
      expect(baseB.semantic, profile).not.toBe(baseA.semantic);
      expect(completeXmiSnapshot(drifted), profile).not.toBe(completeXmiSnapshot(env));
      const subject = createXmiGateSubject(profile);
      expect(runGate(subject, { ...corpus, baselines: [baseB] }).cases[0]?.status, profile).toBe("failed");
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
      expect(runGate(driftedImport, corpus).cases[0]?.status, profile).toBe("failed");
    }
  });

  it("r3_m3_witness_predicates_pin_expected_facts_and_reject_consistent_substitutions", () => {
    const substitutions: readonly [XmiGateProfile, string, string, string, string][] = [
      ["archimate", "R05", "element-name", 'name="Zone"', 'name="Substituted"'],
      ["archimate", "R05", "box-geometry", "Right=240;", "Right=241;"],
      ["archimate", "R06", "customer-name", 'name="Customer"', 'name="Substituted"'],
      ["archimate", "R06", "doc-text", "Primary actor label slot", "Substituted actor label slot"],
      ["archimate", "R06", "alias", 'alias="Customer alias"', 'alias="Substituted alias"'],
      ["archimate", "R11", "element-name", 'name="Ledger"', 'name="Substituted"'],
      ["archimate", "R11", "access-stereotype", "ArchiMate_Access", "ArchiMate_Flow"],
      ["archimate", "R14", "shared-entity-name", 'name="Portal"', 'name="Substituted"'],
      ["archimate", "R14", "view-name", 'name="Application View"', 'name="Altered View"'],
      ["archimate", "R27", "element-name", 'name="Author"', 'name="Substituted"'],
      ["archimate", "R27", "box-geometry", "Left=160;", "Left=161;"],
      ["erd", "R06", "customer-name", 'name="Customer"', 'name="Substituted"'],
      ["erd", "R06", "doc-text", "Customer master record", "Substituted master record"],
      ["erd", "R06", "alias", 'alias="Client"', 'alias="Substituted"'],
      ["erd", "R11", "part-name", 'name="customer_id"', 'name="cust_id"'],
      ["erd", "R11", "key-flag", 'name="customer_id" isID="true"', 'name="customer_id" isID="false"'],
      ["erd", "R14", "shared-class-name", 'name="Customer"', 'name="Substituted"'],
      ["erd", "R14", "view-name", 'name="Logical Model"', 'name="Altered Model"'],
      ["erd", "R27", "class-name", 'name="Customer"', 'name="Substituted"'],
      ["erd", "R27", "box-geometry", "Left=240;", "Left=241;"],
    ];
    const disk = { archimate: loadWitnesses("archimate"), erd: loadWitnesses("erd") };
    for (const profile of ["archimate", "erd"] as const) {
      const defaults = defaultXmiWitnesses(profile);
      for (const [path, bytes] of Object.entries(disk[profile])) expect(completeXmiSnapshot(pairOf(profile, bytes).projection, pairOf(profile, bytes).holder), `${profile}:${path}`).toBe(completeXmiSnapshot(pairOf(profile, defaults[path]!).projection, pairOf(profile, defaults[path]!).holder));
    }
    for (const [profile, row, label, from, to] of substitutions) {
      const path = `tests/diagram-pivot/fixtures/xmi/${profile}/coverage/${row.toLowerCase()}/model.xmi`;
      const mutated = subXml(disk[profile][path]!, from, to);
      expect(verifyXmiWitness(profile, row, mutated).status, `${profile}:${row}:${label}:roundtrip`).toBe("failed");
      const pair = pairOf(profile, mutated);
      expect(checkXmiWitnessPair(profile, row, pair, pair).status, `${profile}:${row}:${label}:consistent-pair`).toBe("failed");
    }
    const tampered = { ...disk.archimate, "tests/diagram-pivot/fixtures/xmi/archimate/coverage/r06/model.xmi": subXml(disk.archimate["tests/diagram-pivot/fixtures/xmi/archimate/coverage/r06/model.xmi"]!, 'name="Customer"', 'name="Substituted"') };
    const gate = verifyXmiCoverageGate("archimate", XMI_ARCHI_COVERAGE_ENTRIES, tampered);
    expect(gate.status).toBe("failed");
    if (gate.status === "failed") expect(gate.faults.some((f) => f.includes("R06"))).toBe(true);
  });
});
