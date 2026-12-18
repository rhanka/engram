import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import sparx from "../../engram-sparx/lib/archimate32-relations.json";
import vendored from "../../src/togaf/sparx-relations.json";
import notation from "../../src/diagram-pivot/notation-table.json";
import * as data from "../../src/ontology-guardian/diagram-matrix-data.js";
import { ARCHIMATE_V2 } from "../../src/ontology-guardian/diagram-profiles.js";
import { ARCHIMATE_V2_PIN } from "../../src/ontology-guardian/diagram-registry.js";
import { NATIVE_EXACT_PINS } from "../../src/sheet-ontology/metamodel-pins.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { verifyArchimate } from "../../src/togaf/carriers.js";
import { createProjection, type Carrier, type Projection } from "../../src/togaf/matrix.js";
const read = (name: string) => JSON.parse(readFileSync("profiles/togaf/0.1.0/" + name + ".json", "utf8"));
const policy = read("archimate"), { profilePin } = read("discovery");
const project = createProjection(policy);
const invalid = "togaf-carrier-invalid", denied = "togaf-matrix-denied", pair = "togaf-realization-pair-denied";
function refuses(error: unknown, code: string, path: string) {
  expect(error).toBeInstanceOf(LinkedRefusal);
  expect(error).toMatchObject({ code: "invalid_input", diagnostics: [{ code, severity: "error", path, subjectRef: path + "[0]" }] });
}
function check(input: Projection, code?: string, target: "core" | "sparx" = "core") {
  const { report, refusal, omitted } = project(target, input);
  expect(omitted).toBe(false);
  if (code) {
    refuses(refusal, code, "predicate" in input ? "edges" : "bindings");
    expect(report).toStrictEqual({ ok: false, diagnostics: refusal!.diagnostics });
  } else expect([report, refusal]).toStrictEqual([{ ok: true, diagnostics: [] }, undefined]);
}
const block = (role: string, type: string, kind: string, id: string): Carrier => ({ role, type, kind, id });
const edge = (type = "realization", a = "s", b = "a", directed = true) =>
  ({ type, directed, ends: [{ role: "source", entity: a }, { role: "target", entity: b }] });
const s = block("SBB", "business-process", "BusinessProcess", "s");
const a = block("ABB", "business-service", "BusinessService", "a");
const fact = { predicate: "realizes", from: s, to: a, claim: edge() } as const;
it.each(["toString", "__proto__", "constructor", "nope"])("denies unmapped predicate %s", predicate => {
  check({ predicate, from: s, to: a, claim: {} } as unknown as Projection, denied);
});
it("refuses a null projection before checking for a predicate", () => {
  const { report, refusal, omitted } = project("core", null as never);
  refuses(refusal, "togaf-shape-invalid", "bindings");
  expect(omitted).toBe(false);
  expect(report).toStrictEqual({ ok: false, diagnostics: refusal!.diagnostics });
});
it("pins the native content and artifact separately and rejects drift", () => {
  expect(policy.native).toEqual({ profileId: "archimate@2", coordinate: "0.2.0", ref: ARCHIMATE_V2_PIN.version,
    contentDigest: ARCHIMATE_V2_PIN.contentDigest, artifactDigest: ARCHIMATE_V2.artifactDigest });
  expect(NATIVE_EXACT_PINS).toContainEqual(expect.objectContaining(policy.native));
  expect(verifyArchimate(policy, profilePin).notation).toEqual(notation.pin);
  function reject(input: unknown) {
    try { verifyArchimate(input, profilePin); } catch (e) { return refuses(e, "togaf-pack-invalid", "bindings"); }
    throw new Error("accepted changed authority");
  }
  reject({ ...policy, pairs: {} });
  for (const key of ["contentDigest", "artifactDigest"]) reject({ ...policy, native: { ...policy.native, [key]: "0".repeat(64) } });
  const { contentDigest, artifactDigest } = ARCHIMATE_V2;
  try {
    Object.assign(ARCHIMATE_V2_PIN, { contentDigest: "changed" }); reject(policy);
    Object.assign(ARCHIMATE_V2_PIN, { contentDigest }); Object.assign(ARCHIMATE_V2, { artifactDigest: "changed" });
    reject({ ...policy, native: { ...policy.native, artifactDigest: "changed" } });
  } finally { Object.assign(ARCHIMATE_V2_PIN, { contentDigest }); Object.assign(ARCHIMATE_V2, { artifactDigest }); }
});
it("regenerates all 132 pairs including Node, SystemSoftware and Device → Node denials", () => {
  const names = new Map(notation.rows.filter(r => r.profile === "archimate@2").map(r => [r.type, r.label.en]));
  const tuples = data.expandMatrixTuples(), { blocks, context } = policy;
  const list = (role: string) => Object.keys(blocks).flatMap(k => blocks[k][role].map((t: string) => block(role, t, k, role)));
  const sources = list("SBB"), targets = list("ABB");
  expect([sources.length, targets.length]).toEqual([12, 11]);
  expect(blocks.DataEntity).toEqual({ ABB: ["business-object", "data-object"], SBB: ["data-object", "artifact"] });
  expect(blocks.TechnologyComponent).toEqual({ ABB: ["node", "system-software"], SBB: ["node", "system-software", "device"] });
  for (const b of [...sources, ...targets]) if (!["DataEntity", "TechnologyComponent"].includes(b.kind!)) expect(names.get(b.type)).toBe(b.kind);
  expect(context).toEqual({ Capability: "capability", Requirement: "requirement", Principle: "principle",
    Constraint: "constraint", Plateau: "plateau", Gap: "gap", WorkPackage: "work-package" });
  for (const type of new Set([...sources, ...targets].map(b => b.type).concat(Object.values<string>(context)))) {
    const { name, layer, aspect } = data.ARCHIMATE_CATALOGUE.find(c => c.id === type)!;
    expect([names.get(type), policy.catalogue[type]]).toEqual([name, { layer, aspect }]);
  }
  const core: Record<string, string[]> = {}, subset: typeof core = {}; let shared = 0;
  for (const from of sources) {
    core[from.type] = []; subset[from.type] = [];
    for (const to of targets) {
      const [x, y] = [names.get(from.type)!, names.get(to.type)!];
      const allowed = data.matrixAllows(tuples, "realization", from.type, to.type);
      const known = sparx.elements.includes(x) && sparx.elements.includes(y);
      const supported = known && sparx.allowed[x][y].includes("Realization");
      if (known) { shared++; expect(supported).toBe(allowed); }
      if (allowed) core[from.type]!.push(to.type);
      if (supported) subset[from.type]!.push(to.type);
      const input = { ...fact, from, to, claim: edge("realization", "SBB", "ABB") };
      check(input, allowed ? undefined : pair);
      check(input, supported ? undefined : allowed ? denied : pair, "sparx");
      if (to.type === "node") expect(allowed).toBe(false);
    }
  }
  expect([shared, Object.values(core).flat().length, Object.values(subset).flat().length]).toEqual([42, 49, 10]);
  expect(policy.pairs).toStrictEqual({ core, sparx: subset });
});
it("Wrong carrier precedes pair and matrix, including standalone unsupported Sparx types", () => {
  check({ ...a, type: "gap" }, invalid); check({ ...a, kind: "unknown" }, invalid);
  check({ ...fact, to: { ...a, kind: "BusinessProcess" }, claim: edge("association") }, invalid);
  check({ ...fact, from: { ...s, type: "business-object", kind: "DataEntity" } }, invalid);
  check({ role: "Gap", type: "plateau", id: "g" }, invalid); check({ role: "Gap", type: "gap", id: "g" }, undefined, "sparx");
  const node = block("ABB", "node", "TechnologyComponent", "n"); check(node); check(node, invalid, "sparx");
  for (const key of ["from", "to"]) expect(project("core", { ...fact, [key]: undefined }).omitted).toBe(true);
});
it("Forbidden pair and Wrong projection preserve ordering and direction", () => {
  check({ ...fact, from: block("SBB", "data-object", "DataEntity", "s"),
    to: block("ABB", "data-object", "DataEntity", "a"), claim: edge("association") }, pair);
  check({ ...fact, from: block("SBB", "system-software", "TechnologyComponent", "s"),
    to: block("ABB", "technology-service", "TechnologyService", "a") }, denied, "sparx");
  for (const claim of [edge("realization", "a", "s"), edge("association"), edge("realization", "s", "a", false),
    { ...edge(), ends: edge().ends.map(e => ({ ...e, role: "target" })) }]) check({ ...fact, claim }, denied);
  check({ ...fact, from: { ...s, role: "ABB" } }, denied);
  check({ ...fact, to: { ...a, role: "SBB" } }, denied);
  check({ ...fact, to: { ...a, id: "s" }, claim: edge("realization", "s", "s") }, denied);
});
it("reverses membership, specializes distinct same-type elements and projects satisfies", () => {
  for (const [predicate, from] of [["abbAt", a], ["sbbAt", s]] as const) {
    const to = { role: "Plateau", type: "plateau", id: "p" };
    check({ predicate, from, to, claim: edge("aggregation", "p", from.id) }, undefined, "sparx");
    check({ predicate, from, to, claim: edge("aggregation", from.id, "p") }, denied);
  }
  for (const [predicate, from] of [["specializesAbb", a], ["specializesSbb", s]] as const) {
    check({ predicate, from, to: { ...from, id: "b" }, claim: edge("specialization", from.id, "b") });
    check({ predicate, from, to: from, claim: edge("specialization", from.id, from.id) }, denied);
  }
  const req = { ...fact, predicate: "satisfies", from: { ...a, id: "s" }, to: { role: "Requirement", type: "requirement", id: "a" } } as const;
  check(req); check(req, denied, "sparx");
});
it("requires an existing association with the exact role binding, end order and direction", () => {
  const claim = edge("association", "a", "s", false);
  const link = { predicate: "guides", from: a, to: s, claim } as const;
  const original = { predicate: "guides", roles: ["ABB", "SBB"], edge: claim };
  check({ ...link, original }, undefined, "sparx"); check(link, denied);
  check({ ...link, original: { ...original, roles: ["SBB", "ABB"] } }, denied);
  check({ ...link, original, claim: edge("association", "a", "s") }, denied);
  check({ ...link, original, claim: edge("association") }, denied);
});
it("requires both tuple authorities even when only one denies", () => {
  const spy = vi.spyOn(data, "matrixAllows");
  try {
    const matrix = (ARCHIMATE_V2.declaration.constraints as unknown as { kind: string; tuples: data.MatrixTuple[] }[]).find(c => c.kind === "relationship-matrix")!;
    for (const governed of [false, true]) {
      spy.mockImplementation(t => (t === matrix.tuples) === governed); check(fact, denied);
    }
    spy.mockReturnValue(true);
    vi.spyOn(vendored.allowed.BusinessProcess.BusinessService, "includes").mockReturnValueOnce(false); check(fact, denied, "sparx");
    check({ predicate: "specializesAbb", from: block("ABB", "data-object", "DataEntity", "s"),
      to: block("ABB", "business-object", "DataEntity", "a"), claim: edge("specialization") }, denied);
  } finally { vi.restoreAllMocks(); }
});
