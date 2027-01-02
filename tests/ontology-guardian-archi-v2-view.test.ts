// archi@2 view admission + V1 checks (ENGRAM r3 D1, r4 §3.7 V1–V6, PLAN W1a).
import { describe, expect, it } from "vitest";
import { ARCHI2_DOSSIER_DESCRIPTOR, ARCHI_DOSSIER_DESCRIPTOR_0_1_0 } from "../src/ontology-guardian/archi2-rules.js";
import { checkArchi2View, drawnEntityIds, type Archi2ViewKind, type Archi2ViewOptions } from "../src/ontology-guardian/archi2-view.js";
import type { NativeEntityOccurrence, NativeSemanticDocument, NativeViewDocument } from "../src/ontology-guardian/diagram-native-types.js";
const options = (viewKind: Archi2ViewKind): Archi2ViewOptions => ({ viewKind, rules: ARCHI2_DOSSIER_DESCRIPTOR });
const [component, logical, deployment] = [options("component"), options("logical"), options("deployment")];
const geo = { x: 0, y: 0, width: 10, height: 10 }, MIXED = "archi2-view-kind-mixed", FOREIGN = "archi2-foreign-record-disallowed", EDGE = "archi2-edge-class-disallowed";
const codes = (d: readonly { readonly code: string }[]) => d.map((x) => x.code);
const mixed = (n: number) => Array.from({ length: n }, () => MIXED);
type Ent = readonly [string, { id: string; profile: string; type: string; attributes: object }];
const ent = (id: string, type: string, profile = "archi@2"): Ent => [id, { id, profile, type, attributes: {} }];
const doc = (entities: readonly Ent[], relations: readonly (readonly [string, unknown])[] = []): NativeSemanticDocument => ({ documentId: "doc-w1", profileRefs: ["archi@2"], entities: Object.fromEntries(entities), relations: Object.fromEntries(relations) } as unknown as NativeSemanticDocument);
const occ = (id: string, entity: string): NativeEntityOccurrence => ({ id, entity, geometry: geo });
const view = (occurrences: readonly NativeEntityOccurrence[], extra: Record<string, unknown> = {}): NativeViewDocument =>
  ({ viewId: "v1", semanticDocumentId: "doc-w1", revision: 1, entityOccurrences: Object.fromEntries(occurrences.map((o) => [o.id, o])), relationOccurrences: {}, portOccurrences: {}, groups: {}, filters: [], presentation: { camera: { x: 0, y: 0, zoom: 1 } }, ...extra } as unknown as NativeViewDocument);
describe("archi@2 view admission (W1a)", () => {
  it("admits the drawn 8 kinds and legend-only generic@2 in component, over a drawn subset", () => {
    const d = doc([ent("e-sys", "system"), ent("e-repo", "repo"), ent("e-pkg", "package"), ent("e-cmp", "component"), ent("e-run", "runtime"), ent("e-svc", "service"), ent("e-api", "api"), ent("e-store", "store"),
      ent("e-legend", "legend", "generic@2"), ent("e-legend-key", "legend-key", "generic@2")]);
    const v = view([occ("o1", "e-sys"), occ("o2", "e-repo"), occ("o3", "e-pkg"), occ("o4", "e-cmp"), occ("o5", "e-run"), occ("o6", "e-svc"), occ("o7", "e-api"), occ("o8", "e-store"), occ("o9", "e-legend"), occ("o10", "e-legend-key")]);
    expect(checkArchi2View(d, v, component)).toEqual([]);
    expect(checkArchi2View(d, undefined, component)).toEqual([]);
    expect(drawnEntityIds(d, v)).toEqual(new Set(Object.keys(d.entities)));
    expect(drawnEntityIds(d)).toEqual(new Set(Object.keys(d.entities)));
    const sub = view([occ("o1", "e-sys"), occ("o2", "e-cmp")]);
    const links: readonly (readonly [string, unknown])[] = [["e-sys", "e-repo"], ["e-repo", "e-pkg"]].map(([c, p], i) => [`r${i}`, { id: `r${i}`, profile: "archi@2", type: "partOf", endpoints: [{ role: "child", target: c }, { role: "parent", target: p }], attributes: {} }]);
    expect(checkArchi2View(doc([ent("e-sys", "system"), ent("e-repo", "repo"), ent("e-pkg", "package"), ent("e-cmp", "component")], links), sub, component)).toEqual([]);
    expect(checkArchi2View(doc([ent("e-sys", "system"), ent("e-repo", "repo"), ent("e-pkg", "package"), ent("e-cmp", "component")]), sub, component).map((x) => [x.code, x.path])).toEqual([[MIXED, "/entities/e-pkg"], [MIXED, "/entities/e-repo"]]);
    expect(drawnEntityIds(d, sub)).toEqual(new Set(["e-sys", "e-cmp"]));
  });
  it("refuses actor and artifact(doc) drawn in component, admits both in logical (OQ-E2 → A)", () => {
    const d = doc([ent("e-act", "actor"), ent("e-doc", "artifact")]), v = view([occ("o1", "e-act"), occ("o2", "e-doc")]);
    const refused = checkArchi2View(d, v, component);
    expect(codes(refused)).toEqual(mixed(2));
    expect(refused.map((x) => x.path)).toEqual(["/entityOccurrences/o1", "/entityOccurrences/o2"]);
    expect(checkArchi2View(d, undefined, component).map((x) => x.path)).toEqual(["/entities/e-act", "/entities/e-doc"]);
    expect(checkArchi2View(d, v, logical)).toEqual([]);
    expect(codes(checkArchi2View(undefined as never, v, component))).toEqual(["archi-input-invalid"]);
  });
  it("checks only the drawn set when a view is passed (D1 scope rule)", () => {
    const d = doc([ent("e-cn", "computeNode"), ent("e-repo", "repo")], [["r0", { id: "r0", profile: "archi@2", type: "managedIn", endpoints: [{ role: "source", target: "e-cn" }, { role: "target", target: "e-repo" }], attributes: {} }]]), v = view([occ("o1", "e-cn")]);
    expect(codes(checkArchi2View(d, v, deployment))).toEqual([]);
    expect(drawnEntityIds(d, v)).toEqual(new Set(["e-cn"]));
  });
  it("refuses drawn foreign profiles by profile, never by kind (F-08: generic@2 is legend-only)", () => {
    const d = doc([ent("e-gnode", "node", "generic@2"), ent("e-am", "application-component", "archimate@2")]);
    const v = view([occ("o1", "e-gnode"), occ("o2", "e-am")]);
    expect(codes(checkArchi2View(d, v, component))).toEqual([FOREIGN, FOREIGN]);
    expect(codes(checkArchi2View(d, v, logical))).toEqual([FOREIGN, FOREIGN]);
  });
  it("deployment admits computeNode and refuses a bare component", () => {
    expect(checkArchi2View(doc([ent("e-cn", "computeNode")]), undefined, deployment)).toEqual([]);
    expect(codes(checkArchi2View(doc([ent("e-cmp", "component")]), view([occ("o1", "e-cmp")]), deployment))).toEqual(mixed(1));
  });
  it("refuses duplicate occurrences (V1) and a view.viewKind mismatch", () => {
    const d = checkArchi2View(doc([ent("e-cmp", "component")]), view([occ("o1", "e-cmp"), occ("o2", "e-cmp"), occ("o3", "e-cmp")]), component);
    expect(codes(d)).toEqual(["archi-occurrence-duplicate", "archi-occurrence-duplicate"]);
    expect(d[0]?.path).toBe("/entityOccurrences/o2");
    expect(d[1]?.message).toContain("already drawn as o1");
    const m = checkArchi2View(doc([ent("e-cmp", "component")]), view([occ("o1", "e-cmp")], { viewKind: "logical" }), component);
    expect(codes(m)).toEqual(mixed(1));
    expect(m[0]).toMatchObject({ path: "/viewKind", nodeId: "v1", subjectRef: "v1" });
    expect(codes(checkArchi2View(doc([]), undefined, { viewKind: "component" } as Archi2ViewOptions))).toEqual(["archi-input-invalid"]);
    expect(codes(checkArchi2View(doc([]), {} as NativeViewDocument, component))).toEqual(["archi-input-invalid"]);
  });
});
type Rel = readonly [string, { id: string; profile: string; type: string; endpoints: readonly { role: string; target: string }[]; attributes: object }];
const ends = (source: string, target: string, role = "source", role2 = "target") => [{ role, target: source }, { role: role2, target }];
const rel = (id: string, type: string, endpoints = ends("e-cmp", "e-pkg"), attributes: object = {}): Rel => [id, { id, profile: "archi@2", type, endpoints, attributes }];
describe("archi@2 view admission (W1b)", () => {
  it("admits transitive partOf/managedIn ancestors, dataEntityRef dataEntity, and generic@2 legend", () => {
    const ents = [ent("e-cmp", "component"), ent("e-pkg", "package"), ent("e-repo", "repo"), ent("e-de", "dataEntity"), ent("e-leg", "legend", "generic@2")];
    const rels = [rel("r1", "partOf", ends("e-cmp", "e-pkg", "child", "parent")), rel("r2", "managedIn", ends("e-pkg", "e-repo")), rel("r3", "calls", ends("e-cmp", "e-cmp"), { dataEntityRef: "e-de" })];
    expect(checkArchi2View(doc(ents, rels), view([occ("o1", "e-cmp")]), component)).toEqual([]);
    expect(checkArchi2View(doc(ents), view([occ("o1", "e-cmp")]), component).map((x) => [x.code, x.path])).toEqual([[MIXED, "/entities/e-de"], [MIXED, "/entities/e-pkg"], [MIXED, "/entities/e-repo"]]);
  });
  it("refuses undrawn children, disconnected pairs, unlinked archi@2 kinds, and laundered foreign entities", () => {
    const child = doc([ent("e-pkg", "package"), ent("e-kid", "component")], [rel("r1", "partOf", ends("e-kid", "e-pkg", "child", "parent"))]);
    expect(checkArchi2View(child, view([occ("o1", "e-pkg")]), component).map((x) => [x.code, x.path])).toEqual([[MIXED, "/entities/e-kid"]]);
    const island = doc([ent("e-cmp", "component"), ent("u1", "service"), ent("u2", "package")], [rel("r1", "partOf", ends("u1", "u2"))]);
    expect(codes(checkArchi2View(island, view([occ("o1", "e-cmp")]), component))).toEqual([MIXED, MIXED]);
    expect(checkArchi2View(doc([ent("e-cn", "computeNode"), ent("e-repo", "repo")]), view([occ("o1", "e-cn")]), deployment).map((x) => [x.code, x.path])).toEqual([[MIXED, "/entities/e-repo"]]);
    expect(checkArchi2View(doc([ent("e-cn", "computeNode"), ent("e-repo", "repo")], [rel("r1", "managedIn", ends("e-cn", "e-repo"))]), view([occ("o1", "e-cn")]), deployment)).toEqual([]);
    const laundered = doc([ent("e-cmp", "component"), ent("e-am", "application-component", "archimate@2"), ent("e-gn", "node", "generic@2")],
      [rel("r1", "partOf", ends("e-cmp", "e-am")), rel("r2", "calls", ends("e-cmp", "e-cmp"), { dataEntityRef: { value: "e-gn" } })]);
    expect(checkArchi2View(laundered, view([occ("o1", "e-cmp")]), component).map((x) => [x.code, x.path])).toEqual([[FOREIGN, "/entities/e-am"], [FOREIGN, "/entities/e-gn"]]);
  });
  it("gates drawn arrow edge classes (invokes → code 8, calls/executes → ok) and skips rows without allowedArrowEdgeClasses", () => {
    const d = doc([ent("e-svc", "service"), ent("e-rt", "runtime")], [rel("r1", "invokes", ends("e-svc", "e-rt"))]);
    expect(checkArchi2View(d, undefined, component).map((x) => [x.code, x.path])).toEqual([[EDGE, "/relations/r1"]]);
    expect(checkArchi2View(d, view([occ("o1", "e-svc"), occ("o2", "e-rt")]), component).map((x) => [x.code, x.path])).toEqual([[EDGE, "/relations/r1"]]);
    expect(checkArchi2View(doc([ent("e-svc", "service"), ent("e-rt", "runtime")], [rel("r2", "partOf", ends("e-svc", "e-rt", "child", "parent")), rel("r1", "invokes", ends("e-svc", "e-rt"))]), view([occ("o1", "e-svc")]), component).map((x) => x.path)).toEqual(["/relations/r1"]);
    expect(checkArchi2View(doc([ent("e-svc", "service")], [rel("r1", "invokes", ends("e-cmp", "e-rt"))]), view([occ("o1", "e-svc")]), component)).toEqual([]);
    expect(checkArchi2View(d, undefined, logical)).toEqual([]);
    expect(checkArchi2View(d, undefined, deployment)).toEqual([]);
    const ok = doc([ent("e-svc", "service"), ent("e-rt", "runtime"), ent("e-pkg", "package")],
      [rel("r1", "calls", ends("e-svc", "e-svc")), rel("r2", "executes", ends("e-rt", "e-svc")), rel("r3", "invokes", ends("e-pkg", "e-pkg")), rel("r4", "partOf", ends("e-svc", "e-pkg"))]);
    expect(checkArchi2View(ok, view([occ("o1", "e-svc"), occ("o2", "e-rt")]), component)).toEqual([]);
    expect(codes(checkArchi2View(doc([ent("e-cmp", "component")], [rel("r1", "typoArrow", ends("e-cmp", "e-cmp"))]), undefined, component))).toEqual([]);
  });
});

it("admits the explicit draft and exact generic legend with the reissued rule sheet", () => {
  const current = {
    ...doc([ent("e-sys", "system", "archi@0.3.0"), ent("e-legend", "legend", "generic@0.3.0")]),
    schemaVersion: "0.2.0" as const,
    profileRefs: ["archi@0.3.0", "generic@0.3.0"],
  };
  const rendered = view([occ("o1", "e-sys"), occ("o2", "e-legend")]);
  expect(checkArchi2View(current, rendered, { viewKind: "component", rules: ARCHI_DOSSIER_DESCRIPTOR_0_1_0 })).toEqual([]);
  expect(codes(checkArchi2View(current, rendered, options("component")))).toEqual(["archi-input-invalid"]);
});
