// RED M6 review round 1 (applied up front): witnesses for the O5 review
// lessons — B1 individual per-construct discriminators and no production
// overrides; B2 complete G1 projection baselines (documentation, tags,
// properties, box, route loss and route addition all fail G1); M1 the G2
// fault really mutates the aliased exported bytes; M2 binding-removed on a
// bound corpus (stripped state, no state, regenerated identifier); M4
// advertised ontology rows derived only from verified witnesses; M5 the
// port and corpus builders validate inputs and never throw.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { qualifyCodec } from "../../src/diagram-pivot/codec-registry.js";
import { runGate, type GateCodec } from "../../src/diagram-pivot/gate.js";
import { resolveSparxIds } from "../../src/diagram-pivot/sparx-ids.js";
import { openSparxState, sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { XMI_PINNED_UML_NS, XMI_PINNED_XMI_NS, XMI_ADMITTED_CONSTRUCTS } from "../../src/diagram-pivot/xmi/xmi-inventory.js";
import { XMI_ARCHI_COVERAGE_ENTRIES, XMI_ERD_COVERAGE_ENTRIES } from "../../src/diagram-pivot/xmi/coverage-xmi.js";
import { XMI_CONSTRUCT_DISCRIMINATORS, measureXmiPerConstruct, observedXmiConstructs } from "../../src/diagram-pivot/xmi/xmi-gate-discriminators.js";
import { createXmiGateCodec } from "../../src/diagram-pivot/xmi/xmi-gate-port.js";
import { buildXmiBoundCorpus, buildXmiSyntheticCorpus, createXmiGateSubject, createXmiSyntheticCorpus, runXmiSyntheticGate } from "../../src/diagram-pivot/xmi/xmi-gate.js";
import type { XmiGateProfile } from "../../src/diagram-pivot/xmi/xmi-gate.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../.."), enc = new TextEncoder();
const dec = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(b);
const PROFILES: readonly XmiGateProfile[] = ["archimate", "erd"];
const BOUND_ID: Record<XmiGateProfile, string> = { archimate: "GUID-C1", erd: "GUID-CUST" };
const loadWitnesses = (profile: XmiGateProfile): Record<string, Uint8Array> => {
  const entries = profile === "archimate" ? XMI_ARCHI_COVERAGE_ENTRIES : XMI_ERD_COVERAGE_ENTRIES;
  return Object.fromEntries(entries.filter((e) => e.claimed && e.witness).map((e) => [e.witness!, new Uint8Array(readFileSync(resolve(ROOT, e.witness!)))]));
};
function interceptExport(profile: XmiGateProfile, mutate: (xml: string) => string): GateCodec {
  const inner = createXmiGateCodec(profile);
  return {
    exportFiles(req) {
      const res = inner.exportFiles(req);
      if (res.status !== "ok") return res;
      const raw = dec(res.files[0]!.bytes), changed = mutate(raw);
      expect(changed).not.toBe(raw);
      return { ...res, files: [{ ...res.files[0]!, bytes: enc.encode(changed) }] };
    },
    importFile: (input) => inner.importFile(input),
  };
}

describe("M6 r1 witnesses (B1-B2, M1-M2, M4-M5)", () => {
  it("r1_b1_no_production_override_and_individual_discriminators", () => {
    const overridden = runXmiSyntheticGate({ importCases: ["xmi.root"], exportCases: ["xmi.root"] } as never);
    for (const profile of PROFILES) expect(overridden[profile].perConstruct, profile).toMatchObject({
      inventoryCount: XMI_ADMITTED_CONSTRUCTS.length, importCaseCount: XMI_ADMITTED_CONSTRUCTS.length, importFaults: [],
    });
    expect(XMI_CONSTRUCT_DISCRIMINATORS).toHaveLength(XMI_ADMITTED_CONSTRUCTS.length);
    for (const d of XMI_CONSTRUCT_DISCRIMINATORS) {
      const adm = admitXmi(d.xml);
      expect(adm.status, d.id).toBe("ok");
      const entry = XMI_ADMITTED_CONSTRUCTS.find((e) => e.id === d.id)!;
      if (adm.status === "ok") { expect(observedXmiConstructs(adm.root), d.id).toContain(entry.element); expect(observedXmiConstructs(adm.root).length, d.id).toBeLessThan(XMI_ADMITTED_CONSTRUCTS.length); }
    }
    const poisoned = XMI_CONSTRUCT_DISCRIMINATORS.map((d, i) => (i === 0 ? { id: d.id, xml: enc.encode("<bad/>") } : d));
    const m = measureXmiPerConstruct(poisoned, poisoned);
    expect(m.importCases).not.toContain(XMI_ADMITTED_CONSTRUCTS[0]!.id);
    expect(m.exportCases).not.toContain(XMI_ADMITTED_CONSTRUCTS[0]!.id);
  });

  it("r1_b2_g1_detects_documentation_tag_property_box_and_route_loss_and_route_addition", () => {
    const cases: readonly [string, (xml: string) => string][] = [
      ["doc-loss", (x) => x.replace(/<documentation\b[^>]*\/>/, "")],
      ["tags-loss", (x) => x.replace(/<tags>[\s\S]*?<\/tags>/, "")],
      ["properties-loss", (x) => x.replace(/<properties\b[^>]*\/>/, "")],
      ["box-loss", (x) => x.replace(/ geometry="Left=[^"]*"/, "")],
      ["route-loss", (x) => x.replace(/ geometry="EDGE=[^"]*"/, "")],
    ];
    for (const profile of PROFILES) {
      const corpus = buildXmiSyntheticCorpus(profile), subject = createXmiGateSubject(profile);
      for (const [label, fn] of cases) expect(runGate({ ...subject, codec: interceptExport(profile, fn) }, corpus).cases[0]?.status, `${profile}:${label}`).toBe("failed");
    }
    const archiCorpus = buildXmiSyntheticCorpus("archimate");
    const routeAdded = (x: string): string => x.replace(/(<element subject="[^"]*")\/>/, '$1 geometry="EDGE=1$50:15$60:15"/>');
    expect(runGate({ ...createXmiGateSubject("archimate"), codec: interceptExport("archimate", routeAdded) }, archiCorpus).cases[0]?.status).toBe("failed");
  });

  it("r1_m1_g2_fault_mutates_aliased_bytes_and_fails_g2_alone", () => {
    for (const profile of PROFILES) {
      const corpus = buildXmiSyntheticCorpus(profile), faulty = createXmiGateCodec(profile, { g2ByteIsolation: true }), clean = createXmiGateCodec(profile);
      const expF = faulty.exportFiles(corpus.request), expC = clean.exportFiles(corpus.request);
      expect(expF.status, profile).toBe("ok"); expect(expC.status, profile).toBe("ok");
      if (expF.status !== "ok" || expC.status !== "ok") continue;
      const before = Uint8Array.from(expF.files[0]!.bytes), edited = corpus.script!.bytes(Uint8Array.from(before))!;
      faulty.importFile({ codec: "xmi", bytes: edited }); clean.importFile({ codec: "xmi", bytes: edited });
      expect(expF.files[0]!.bytes, profile).not.toEqual(before);
      expect(expC.files[0]!.bytes, profile).toEqual(before);
    }
    const gated = runXmiSyntheticGate({ faults: { g2ByteIsolation: true } });
    for (const profile of PROFILES) expect(gated[profile].gate.cases.map((c) => [c.case, c.status]), profile).toEqual([["G1", "passed"], ["G2", "failed"], ["G3", "passed"]]);
  });

  it("r1_m2_binding_removed_exercises_bound_ids_stripped_state_and_specific_diagnostics", () => {
    for (const profile of PROFILES) {
      const stateless = buildXmiSyntheticCorpus(profile), sExp = createXmiGateCodec(profile).exportFiles(stateless.request);
      expect(sExp.status, profile).toBe("ok");
      if (sExp.status === "ok") expect(stateless.tamper!(Uint8Array.from(sExp.files[0]!.bytes), "binding-removed"), profile).toBeUndefined();
      const bound = buildXmiBoundCorpus(profile);
      expect(bound.status, profile).toBe("ok");
      if (bound.status !== "ok") continue;
      const codec = createXmiGateCodec(profile), bExp = codec.exportFiles(bound.corpus.request);
      expect(bExp.status, profile).toBe("ok");
      if (bExp.status !== "ok" || bExp.state === undefined) continue;
      const opened = openSparxState(bExp.state, { codec: "xmi", version: "0.1.0" });
      expect(opened.status, profile).toBe("ok");
      if (opened.status !== "ok") continue;
      const kept = Object.fromEntries(Object.entries(opened.body.recordBindings).filter(([k]) => !k.includes(BOUND_ID[profile])));
      const stripped = sealSparxState({ codec: "xmi", version: "0.1.0", bindings: opened.body.bindings, baselines: opened.body.baselines, recordBindings: kept });
      expect(stripped.status, profile).toBe("ok");
      if (stripped.status !== "ok") continue;
      const lost = codec.importFile({ codec: "xmi", bytes: Uint8Array.from(bExp.files[0]!.bytes), state: stripped.state });
      expect(lost.status, profile).toBe("unverified");
      expect(lost.diagnostics.map((d) => d.code), profile).toContain("codec-binding-missing");
      const noState = codec.importFile({ codec: "xmi", bytes: Uint8Array.from(bExp.files[0]!.bytes) });
      expect(noState.status, profile).toBe("unverified");
      expect(noState.diagnostics.map((d) => d.code), profile).toContain("codec-binding-missing");
      const conflict = codec.importFile({ codec: "xmi", bytes: bound.corpus.tamper!(Uint8Array.from(bExp.files[0]!.bytes), "binding-removed")!, state: bExp.state });
      expect(conflict.status, profile).toBe("unverified");
      expect(conflict.diagnostics.map((d) => d.code), profile).toContain("codec-binding-conflict");
    }
  });

  it("r1_m4_advertised_ontology_rows_derived_from_verified_witnesses_only", () => {
    const witnesses = { ...loadWitnesses("archimate"), ...loadWitnesses("erd") };
    const bad = { ...witnesses, "tests/diagram-pivot/fixtures/xmi/archimate/coverage/r14/model.xmi": witnesses["tests/diagram-pivot/fixtures/xmi/archimate/coverage/r05/model.xmi"]! };
    const res = runXmiSyntheticGate({ witnesses: bad });
    expect(res.archimate.claimedOntologyRows).toEqual(["R05", "R06", "R11", "R27"]);
    expect(res.archimate.formatCoverage.status).toBe("unasserted");
    expect(res.erd.claimedOntologyRows.length).toBeGreaterThan(0);
    const subject = createXmiGateSubject("archimate", {}, bad);
    expect(subject.ontology).toEqual(["R05", "R06", "R11", "R27"]);
    const qualified = qualifyCodec(subject, buildXmiSyntheticCorpus("archimate", { rows: subject.ontology }));
    expect(qualified.status).toBe("ok");
    if (qualified.status === "ok") expect(qualified.codec.ontology).toEqual(["R05", "R06", "R11", "R27"]);
    for (const profile of PROFILES) expect(qualifyCodec(createXmiGateSubject(profile, {}, {}), buildXmiSyntheticCorpus(profile)).status, profile).toBe("refused");
  });

  it("r1_m5_port_and_corpus_validate_inputs_and_never_throw", () => {
    for (const profile of PROFILES) {
      const codec = createXmiGateCodec(profile);
      for (const badReq of [{ codec: "xmi", diagrams: { s: { envelope: { elements: [] }, frame: "engram-scene-px/1", ranks: [] } } }, null, { codec: "xmi", diagrams: null }]) {
        expect(() => codec.exportFiles(badReq as never), profile).not.toThrow();
        expect(codec.exportFiles(badReq as never).status, profile).toBe("refused");
      }
      for (const badImp of [{ codec: "xmi", bytes: null }, null]) {
        expect(() => codec.importFile(badImp as never), profile).not.toThrow();
        expect(codec.importFile(badImp as never).status, profile).toBe("refused");
      }
      const noBox = enc.encode(`<xmi:XMI xmlns:xmi="${XMI_PINNED_XMI_NS}" xmlns:uml="${XMI_PINNED_UML_NS}" xmi:version="2.5.1"><uml:Model xmi:type="uml:Model" xmi:id="M1" name="Root"/></xmi:XMI>`);
      for (const badCorpus of [{ xml: enc.encode("<bad/>") }, { xml: noBox }, { xml: null as never }, null as never]) {
        expect(() => createXmiSyntheticCorpus(profile, badCorpus), profile).not.toThrow();
        expect(createXmiSyntheticCorpus(profile, badCorpus).status, profile).toBe("refused");
      }
      const init = resolveSparxIds({ expect: { codec: "xmi", version: "0.1.0" }, presented: [] });
      expect(init.status, profile).toBe("ok");
    }
  });
});
