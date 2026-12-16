// RED O5 review round 1: one witness per BLOCKING and MAJOR finding
// (B1 per-construct discriminators & no production overrides; B2 complete G1
// projection baselines & placement addition/removal; M1 real G2 byte aliasing/
// mutation; M2 bound foreign-ID binding-removed; M3 exact witness predicates &
// negative/drift discriminators per row; M4 ontology claims from verified
// witnesses; M5 input validation & never-throw port/corpus).
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { qualifyCodec } from "../../src/diagram-pivot/codec-registry.js";
import { runGate, type GateCodec } from "../../src/diagram-pivot/gate.js";
import { OEF_DESCRIPTOR } from "../../src/diagram-pivot/sparx-descriptors.js";
import { deriveSourceId } from "../../src/diagram-pivot/sparx-ids.js";
import { openSparxState, sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import { OEF_COVERAGE_ENTRIES, checkOefWitnessPair, verifyOefWitness, type OefProjectionOk } from "../../src/diagram-pivot/oef/coverage-oef.js";
import { admitOef } from "../../src/diagram-pivot/oef/oef-admit.js";
import { OEF_NAMESPACE } from "../../src/diagram-pivot/oef/oef-detect.js";
import { buildOefBoundCorpus, buildOefSyntheticCorpus, createOefGateSubject, createOefSyntheticCorpus, runOefSyntheticGate } from "../../src/diagram-pivot/oef/oef-gate.js";
import { OEF_CONSTRUCT_DISCRIMINATORS, measureOefPerConstruct } from "../../src/diagram-pivot/oef/oef-gate-discriminators.js";
import { createOefGateCodec } from "../../src/diagram-pivot/oef/oef-gate-port.js";
import { completeProjectionSnapshot, defaultOefWitnesses } from "../../src/diagram-pivot/oef/oef-gate-witnesses.js";
import { OEF_INVENTORY } from "../../src/diagram-pivot/oef/oef-inventory.js";
import { oefDiagramRefs, oefElementRefs, oefModelRefs, oefNodeRefs, oefRelationshipRefs, projectOef } from "../../src/diagram-pivot/oef/oef-map.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../.."), XSI = "http://www.w3.org/2001/XMLSchema-instance", enc = new TextEncoder();
const dec = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(b), dId = (refs: readonly string[]): string => deriveSourceId("exchange-3.1", refs);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const loadWitnesses = (): Record<string, Uint8Array> => Object.fromEntries(OEF_COVERAGE_ENTRIES.filter((e) => e.claimed && e.witness).map((e) => [e.witness!, new Uint8Array(readFileSync(resolve(ROOT, e.witness!)))]));
const okProj = (bytes: Uint8Array): OefProjectionOk => { const r = projectOef(bytes); expect(r.status).toBe("ok"); return r as OefProjectionOk; };
function interceptExport(mutate: (xml: string) => string): GateCodec {
  const inner = createOefGateCodec();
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

describe("O5 review r1 witnesses (B1-B2, M1-M5)", () => {
  it("r1_b1_no_production_override_and_individual_discriminators", () => {
    const overridden = runOefSyntheticGate({ importCases: ["oef-model"], exportCases: ["oef-model"] } as never);
    expect(overridden.perConstruct).toMatchObject({ inventoryCount: OEF_INVENTORY.length, importCaseCount: OEF_INVENTORY.length, exportCaseCount: OEF_INVENTORY.length, importFaults: [], exportFaults: [] });
    expect(OEF_CONSTRUCT_DISCRIMINATORS).toHaveLength(OEF_INVENTORY.length);
    for (const d of OEF_CONSTRUCT_DISCRIMINATORS) {
      const adm = admitOef(d.xml);
      expect(adm.status, d.id).toBe("ok");
      if (adm.status === "ok") { expect(adm.seen, d.id).toContain(d.id); expect(adm.seen.length, d.id).toBeLessThan(OEF_INVENTORY.length); }
    }
    const poisoned = OEF_CONSTRUCT_DISCRIMINATORS.map((d, i) => (i === 0 ? { id: d.id, xml: enc.encode("<bad/>") } : d));
    const m = measureOefPerConstruct(poisoned, poisoned);
    expect(m.importCases).not.toContain(OEF_INVENTORY[0]!.id); expect(m.exportCases).not.toContain(OEF_INVENTORY[0]!.id);
  });

  it("r1_b2_g1_detects_documentation_style_and_placement_loss_and_addition", () => {
    const corpus = buildOefSyntheticCorpus(), subject = createOefGateSubject();
    const cases: readonly [string, (xml: string) => string][] = [
      ["doc-loss", (x) => x.replace(/<documentation[^>]*>[^<]*<\/documentation>/, "")],
      ["style-loss", (x) => x.replace(/<style[^>]*\/>/, "")],
      ["box-loss", (x) => x.replace(/<bounds[^>]*x="10"[^>]*\/>/, "")],
      ["view-placement-loss", (x) => x.replace(/<bounds[^>]*x="0"[^>]*\/>/, "").replace(/<bounds[^>]*x="60"[^>]*\/>/, "")],
      ["route-loss", (x) => x.replace(/<bendpoint[^>]*\/>/, "")],
      ["route-added", (x) => x.replace(/(<connection\b[^>]*)\/>/, '$1><bendpoint x="9" y="9"/></connection>')],
    ];
    for (const [label, fn] of cases) expect(runGate({ ...subject, codec: interceptExport(fn) }, corpus).cases[0]?.status, label).toBe("failed");
  });

  it("r1_m1_g2_fault_mutates_aliased_bytes_and_fails_g2_alone", () => {
    const corpus = buildOefSyntheticCorpus(), faulty = createOefGateCodec({ g2ByteIsolation: true }), clean = createOefGateCodec();
    const expF = faulty.exportFiles(corpus.request), expC = clean.exportFiles(corpus.request);
    expect(expF.status).toBe("ok"); expect(expC.status).toBe("ok");
    if (expF.status !== "ok" || expC.status !== "ok") return;
    const before = Uint8Array.from(expF.files[0]!.bytes), edited = corpus.script!.bytes(Uint8Array.from(before))!;
    faulty.importFile({ codec: "oef", bytes: edited }); clean.importFile({ codec: "oef", bytes: edited });
    expect(expF.files[0]!.bytes).not.toEqual(before); expect(expC.files[0]!.bytes).toEqual(before);
    expect(runOefSyntheticGate({ faults: { g2ByteIsolation: true } }).gate.cases.map((c) => [c.case, c.status])).toEqual([["G1", "passed"], ["G2", "failed"], ["G3", "passed"]]);
  });

  it("r1_m2_binding_removed_exercises_bound_foreign_id_and_specific_diagnostic", () => {
    const stateless = buildOefSyntheticCorpus(), sExp = createOefGateCodec().exportFiles(stateless.request);
    expect(sExp.status).toBe("ok");
    if (sExp.status === "ok") expect(stateless.tamper!(Uint8Array.from(sExp.files[0]!.bytes), "binding-removed")).toBeUndefined();
    const bound = buildOefBoundCorpus();
    expect(bound.status).toBe("ok"); if (bound.status !== "ok") return;
    expect(runGate({ ...createOefGateSubject(), descriptor: { ...OEF_DESCRIPTOR, pivot: "partial" as const } }, bound.corpus).cases.map((c) => c.status)).toEqual(["passed", "passed", "passed"]);
    const codec = createOefGateCodec(), bExp = codec.exportFiles(bound.corpus.request);
    expect(bExp.status).toBe("ok"); if (bExp.status !== "ok") return;
    const opened = openSparxState(bExp.state, { codec: "oef", version: "0.1.0" });
    expect(opened.status).toBe("ok"); if (opened.status !== "ok") return;
    const kept = Object.fromEntries(Object.entries(opened.body.recordBindings).filter(([k]) => !k.includes("foreign-host")));
    const stripped = sealSparxState({ codec: "oef", version: "0.1.0", bindings: opened.body.bindings, baselines: opened.body.baselines, recordBindings: kept });
    expect(stripped.status).toBe("ok"); if (stripped.status !== "ok") return;
    const lost = codec.importFile({ codec: "oef", bytes: Uint8Array.from(bExp.files[0]!.bytes), state: stripped.state });
    expect(lost.status).toBe("unverified"); expect(lost.diagnostics.map((d) => d.code)).toContain("codec-binding-missing");
    const noState = codec.importFile({ codec: "oef", bytes: Uint8Array.from(bExp.files[0]!.bytes) });
    expect(noState.status).toBe("unverified"); expect(noState.diagnostics.map((d) => d.code)).toContain("codec-binding-missing");
    const conflict = codec.importFile({ codec: "oef", bytes: bound.corpus.tamper!(Uint8Array.from(bExp.files[0]!.bytes), "binding-removed")!, state: bExp.state });
    expect(conflict.status).toBe("unverified"); expect(conflict.diagnostics.map((d) => d.code)).toContain("codec-binding-conflict");
  });

  it("r1_m3_witness_predicates_reject_semantic_drift_and_negatives_per_row", () => {
    const witnesses = loadWitnesses(), defaults = defaultOefWitnesses();
    for (const [k, v] of Object.entries(witnesses)) expect(completeProjectionSnapshot(okProj(v).pivot, okProj(v)), k).toBe(completeProjectionSnapshot(okProj(defaults[k]!).pivot, okProj(defaults[k]!)));
    const m = oefModelRefs(), g = oefElementRefs("Grouping", 0), h = oefElementRefs("Node", 0), s = oefElementRefs("SystemSoftware", 0);
    const d1 = oefDiagramRefs("Technology", 0), d2 = oefDiagramRefs("Application", 0), nh = oefNodeRefs(d1, h, 0), ns = oefNodeRefs(d1, s, 0), comp = oefRelationshipRefs("Composition", h, s, 0);
    const badR05 = enc.encode(`<model xmlns="${OEF_NAMESPACE}" xmlns:xsi="${XSI}" identifier="${dId(m)}" version="1"><name>B</name><elements><element identifier="${dId(g)}" xsi:type="Grouping"><name>Lonely</name></element><element identifier="${dId(h)}" xsi:type="Node"><name>Host</name></element><element identifier="${dId(s)}" xsi:type="SystemSoftware"><name>OS</name></element></elements><relationships><relationship identifier="${dId(comp)}" xsi:type="Composition" source="${dId(h)}" target="${dId(s)}"/></relationships><diagrams><diagram identifier="${dId(d1)}" viewpoint="Technology"><name>V</name><node identifier="${dId(nh)}" elementRef="${dId(h)}"><bounds x="0" y="0" width="80" height="40"/><node identifier="${dId(ns)}" elementRef="${dId(s)}"><bounds x="10" y="10" width="40" height="20"/></node></node></diagram></diagrams></model>`);
    const badR06 = enc.encode(`<model xmlns="${OEF_NAMESPACE}" xmlns:xsi="${XSI}" identifier="${dId(m)}" version="1"><name>B</name><elements><element identifier="${dId(h)}" xsi:type="Node"><name>H</name><documentation>D</documentation></element><element identifier="${dId(s)}" xsi:type="SystemSoftware"><name>S</name></element></elements><relationships><relationship identifier="${dId(comp)}" xsi:type="Composition" source="${dId(h)}" target="${dId(s)}"/></relationships></model>`);
    const badR11 = enc.encode(`<model xmlns="${OEF_NAMESPACE}" xmlns:xsi="${XSI}" identifier="${dId(m)}" version="1"><name>B</name><elements><element identifier="${dId(h)}" xsi:type="Node"><name>H</name></element></elements><diagrams><diagram identifier="${dId(d1)}" viewpoint="Technology"><name>Empty</name></diagram></diagrams></model>`);
    const badR14 = enc.encode(`<model xmlns="${OEF_NAMESPACE}" xmlns:xsi="${XSI}" identifier="${dId(m)}" version="1"><name>B</name><elements><element identifier="${dId(h)}" xsi:type="Node"><name>H</name></element><element identifier="${dId(s)}" xsi:type="SystemSoftware"><name>S</name></element></elements><diagrams><diagram identifier="${dId(d1)}" viewpoint="Technology"><name>V1</name><node identifier="${dId(nh)}" elementRef="${dId(h)}"><bounds x="0" y="0" width="10" height="10"/></node></diagram></diagrams><diagram identifier="${dId(d2)}" viewpoint="Application"><name>V2</name><node identifier="${dId(oefNodeRefs(d2, s, 0))}" elementRef="${dId(s)}"><bounds x="0" y="0" width="10" height="10"/></node></diagram></model>`);
    expect(verifyOefWitness("R05", badR05).status).toBe("failed"); expect(verifyOefWitness("R06", badR06).status).toBe("failed");
    expect(verifyOefWitness("R11", badR11).status).toBe("failed"); expect(verifyOefWitness("R14", badR14).status).toBe("failed"); expect(verifyOefWitness("R27", badR11).status).toBe("failed");
    const p05 = okProj(witnesses["tests/diagram-pivot/fixtures/oef/coverage/r05/model.oef"]!), d05 = clone(p05); delete (d05.pivot.views[0]!.nodes[1] as { parent?: string }).parent; expect(checkOefWitnessPair("R05", p05, d05).status).toBe("failed");
    const p06 = okProj(witnesses["tests/diagram-pivot/fixtures/oef/coverage/r06/model.oef"]!), d06 = clone(p06); (d06.pivot.elements[0] as { name: string }).name = "Substituted"; expect(checkOefWitnessPair("R06", p06, d06).status).toBe("failed");
    const p11 = okProj(witnesses["tests/diagram-pivot/fixtures/oef/coverage/r11/model.oef"]!), d11 = clone(p11); (d11.pivot.views[0]!.nodes[0] as { occurrence: string }).occurrence = "occ:drifted"; expect(checkOefWitnessPair("R11", p11, d11).status).toBe("failed");
    const p14 = okProj(witnesses["tests/diagram-pivot/fixtures/oef/coverage/r14/model.oef"]!), d14 = clone(p14);
    (d14.pivot.views[1]!.nodes[0] as { entity: string }).entity = p14.pivot.elements.find((e) => e.entity !== d14.pivot.views[1]!.nodes[0]!.entity)!.entity;
    expect(checkOefWitnessPair("R14", p14, d14).status).toBe("failed");
    const p27 = okProj(witnesses["tests/diagram-pivot/fixtures/oef/coverage/r27/model.oef"]!), d27 = clone(p27); (d27 as { placements: unknown }).placements = []; expect(checkOefWitnessPair("R27", p27, d27).status).toBe("failed");
  });

  it("r1_m4_advertised_ontology_rows_derived_from_verified_witnesses", () => {
    const witnesses = loadWitnesses(), bad = { ...witnesses, "tests/diagram-pivot/fixtures/oef/coverage/r14/model.oef": witnesses["tests/diagram-pivot/fixtures/oef/coverage/r05/model.oef"]! };
    const res = runOefSyntheticGate({ witnesses: bad });
    expect(res.claimedOntologyRows).toEqual(["R05", "R06", "R11", "R27"]); expect(res.formatCoverage.status).toBe("unasserted");
    const subject = createOefGateSubject({}, bad); expect(subject.ontology).toEqual(["R05", "R06", "R11", "R27"]);
    const qualified = qualifyCodec(subject, buildOefSyntheticCorpus({ rows: subject.ontology }));
    expect(qualified.status).toBe("ok"); if (qualified.status === "ok") expect(qualified.codec.ontology).toEqual(["R05", "R06", "R11", "R27"]);
    expect(qualifyCodec(createOefGateSubject({}, {}), buildOefSyntheticCorpus()).status).toBe("refused");
  });

  it("r1_m5_port_and_corpus_validate_inputs_and_never_throw", () => {
    const codec = createOefGateCodec();
    for (const badReq of [{ codec: "oef", diagrams: { s: { envelope: { pivot: {} }, frame: "engram-scene-px/1", ranks: [] } } }, null, { codec: "oef", diagrams: null }]) {
      expect(() => codec.exportFiles(badReq as never)).not.toThrow(); expect(codec.exportFiles(badReq as never).status).toBe("refused");
    }
    for (const badImp of [{ codec: "oef", bytes: null }, null]) {
      expect(() => codec.importFile(badImp as never)).not.toThrow(); expect(codec.importFile(badImp as never).status).toBe("refused");
    }
    const noBox = enc.encode(`<model xmlns="${OEF_NAMESPACE}" xmlns:xsi="${XSI}" identifier="${dId(oefModelRefs())}" version="1"><name>N</name><elements><element identifier="${dId(oefElementRefs("Node", 0))}" xsi:type="Node"><name>H</name></element></elements></model>`);
    for (const badCorpus of [{ xml: enc.encode("<bad/>") }, { xml: noBox }, { xml: null as never }, null as never]) {
      expect(() => createOefSyntheticCorpus(badCorpus)).not.toThrow(); expect(createOefSyntheticCorpus(badCorpus).status).toBe("refused");
    }
  });
});
