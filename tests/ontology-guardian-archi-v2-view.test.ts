// archi@2 view admission + V1 checks (ENGRAM r3 D1, r4 §3.7 V1–V6, PLAN W1a).
import { describe, expect, it } from "vitest";
import { ARCHI2_DOSSIER_DESCRIPTOR } from "../src/ontology-guardian/archi2-rules.js";
import { checkArchi2View, drawnEntityIds, type Archi2ViewKind, type Archi2ViewOptions } from "../src/ontology-guardian/archi2-view.js";
import type { NativeEntityOccurrence, NativeSemanticDocument, NativeViewDocument } from "../src/ontology-guardian/diagram-native-types.js";

const options = (viewKind: Archi2ViewKind): Archi2ViewOptions => ({ viewKind, rules: ARCHI2_DOSSIER_DESCRIPTOR });
const [component, logical, deployment] = [options("component"), options("logical"), options("deployment")];
const geo = { x: 0, y: 0, width: 10, height: 10 }, MIXED = "archi2-view-kind-mixed";
const codes = (d: readonly { readonly code: string }[]) => d.map((x) => x.code);
const mixed = (n: number) => Array.from({ length: n }, () => MIXED);
type Ent = readonly [string, { id: string; profile: string; type: string; attributes: object }];

const ent = (id: string, type: string, profile = "archi@2"): Ent => [id, { id, profile, type, attributes: {} }];
const doc = (entities: readonly Ent[], relations: readonly (readonly [string, unknown])[] = []): NativeSemanticDocument =>
  ({ documentId: "doc-w1", profileRefs: ["archi@2"], entities: Object.fromEntries(entities), relations: Object.fromEntries(relations) } as unknown as NativeSemanticDocument);
const occ = (id: string, entity: string): NativeEntityOccurrence => ({ id, entity, geometry: geo });
const view = (occurrences: readonly NativeEntityOccurrence[], extra: Record<string, unknown> = {}): NativeViewDocument =>
  ({ viewId: "v1", semanticDocumentId: "doc-w1", revision: 1, entityOccurrences: Object.fromEntries(occurrences.map((o) => [o.id, o])), relationOccurrences: {}, portOccurrences: {},
    groups: {}, filters: [], presentation: { camera: { x: 0, y: 0, zoom: 1 } }, ...extra } as unknown as NativeViewDocument);

describe("archi@2 view admission (W1a)", () => {
  it("admits the drawn 8 kinds and legend-only generic@2 in component", () => {
    const d = doc([ent("e-sys", "system"), ent("e-cmp", "component"), ent("e-legend", "legend", "generic@2")]);
    const v = view([occ("o1", "e-sys"), occ("o2", "e-cmp"), occ("o3", "e-legend")]);
    expect(checkArchi2View(d, v, component)).toEqual([]);
    expect(checkArchi2View(d, undefined, component)).toEqual([]);
    expect(drawnEntityIds(d, undefined)).toEqual(new Set(["e-sys", "e-cmp", "e-legend"]));
    expect(drawnEntityIds(d, v)).toEqual(new Set(["e-sys", "e-cmp", "e-legend"]));
  });
  it("refuses actor and artifact(doc) drawn in component, admits both in logical (OQ-E2 → A)", () => {
    const d = doc([ent("e-act", "actor"), ent("e-doc", "artifact")]), v = view([occ("o1", "e-act"), occ("o2", "e-doc")]);
    const refused = checkArchi2View(d, v, component);
    expect(codes(refused)).toEqual(mixed(2));
    expect(refused.map((x) => x.path)).toEqual(["/entityOccurrences/o1", "/entityOccurrences/o2"]);
    expect(checkArchi2View(d, v, logical)).toEqual([]);
  });
  it("deployment admits computeNode and refuses a bare component", () => {
    expect(checkArchi2View(doc([ent("e-cn", "computeNode")]), undefined, deployment)).toEqual([]);
    expect(codes(checkArchi2View(doc([ent("e-cmp", "component")]), view([occ("o1", "e-cmp")]), deployment))).toEqual(mixed(1));
  });
  it("refuses duplicate occurrences (V1) and a view.viewKind mismatch", () => {
    const d = checkArchi2View(doc([ent("e-cmp", "component")]), view([occ("o1", "e-cmp"), occ("o2", "e-cmp")]), component);
    expect(codes(d)).toEqual(["archi-occurrence-duplicate"]);
    expect(d[0]?.path).toBe("/entityOccurrences/o2");
    const m = checkArchi2View(doc([ent("e-cmp", "component")]), view([occ("o1", "e-cmp")], { viewKind: "logical" }), component);
    expect(codes(m)).toEqual(mixed(1));
    expect(m[0]?.path).toBe("/viewKind");
  });
});
