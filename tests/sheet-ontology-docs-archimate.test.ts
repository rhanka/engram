import { describe, expect, it, vi } from "vitest";
import { GOVERNED_PROFILES } from "../src/ontology-guardian/diagram-profiles.js";
import { ARCHIMATE_V2_DOCS_OVERLAY, buildArchimateDocs } from "../src/sheet-ontology/archimate-docs-overlay.js";
import { markerSchema } from "../src/sheet-ontology/docs-marker.js";
import { buildProfileDocs } from "../src/sheet-ontology/profile-docs.js";
import { NATIVE_DIAGRAM_PROFILE_PINS } from "../src/sheet-ontology/metamodel-pins.js";
import { NODE_SHEET_CRYPTO_PORT } from "../src/sheet-ontology/node-crypto.js";
import { exportMetamodelRows, type SheetMetamodelDeclaration } from "../src/sheet-ontology/metamodel-export.js";
import { classifyMetamodelRow, createMetamodelResolver, parseMetamodelRows } from "../src/sheet-ontology/metamodel-rows.js";
import { importSheetRowsToDiagram } from "../src/sheet-ontology/diagram-import.js";
import { canonicalJsonBytes, parseYamlCell } from "../src/sheet-ontology/yaml-cell.js";
import { stringifyYamlCell } from "../src/sheet-ontology/yaml-emit.js";
import type { PortableDiagramBundle } from "../src/sheet-ontology/types.js";

// S8b RED (SPEC_EVOL §4, D-06, D-09): the archimate@2 `docs` block is a
// commonPatterns-led sparse overlay over 62 formal element types, composed over
// the S8a generated valueCodec/tabTemplate/rowRules, inside 8,000 UTF-16 chars
// of canonical YAML, with every overlay id and commonPatterns tuple inside the
// formal declaration (S8a review MAJOR 1) and self-tested examples.
// B2: the tuple directions/types follow the ArchiMate 3.2 relationship table
// (§A.1, pinned as the archimate-3.2 matrix) and §5.2 serving, where the source
// is the element that provides. M2: both producers are frozen and deterministic.
// m1: every example tab's marker cell equals the docs tabTemplate.marker.

type Json = Record<string, unknown>;
type Example = { readonly rows: readonly (readonly string[])[]; readonly title: string };
const PIN = NATIVE_DIAGRAM_PROFILE_PINS.find((x) => x.profileId === "archimate@2")!;
const DECL = GOVERNED_PROFILES["archimate@2"]!.declaration as Json;
const DOCS = buildArchimateDocs() as Json;
const PATTERNS = ARCHIMATE_V2_DOCS_OVERLAY.commonPatterns ?? [];
const BASE = { metamodel: PIN.metamodel, ref: PIN.ref, profileId: "archimate@2", contentDigest: PIN.contentDigest };
const KEYS = ["summary", "valueCodec", "tabTemplate", "rowRules", "entityTypes", "relationTypes", "commonPatterns", "constraints", "examples", "antiPatterns"];

// §4 referential integrity: the ids of one formal declaration bucket (constraints key on hierarchyId/matrixId).
const idsOf = (bucket: string): Set<string> =>
  new Set(((DECL[bucket] ?? []) as Json[]).map((x) => (x["id"] ?? x["hierarchyId"] ?? x["matrixId"]) as string));
const ARCHIMATE_MATRIX = ((DECL["constraints"] ?? []) as Json[]).find((c) => c["matrixId"] === "archimate-3.2" && Array.isArray(c["tuples"]))!;
// §4: the formal `relationship-matrix` tuples of archimate-3.2 — the closed set every commonPatterns tuple must be in.
const MATRIX = new Set((ARCHIMATE_MATRIX["tuples"] as Json[]).map((t) => `${t["relationType"]}|${t["sourceType"]}|${t["targetType"]}`));
const tupleOf = (c: Json): string => `${c["relation"]}|${c["source"]}|${c["target"]}`;
// §4: the docs-carrying declaration of archimate@2, digest re-checked by the export.
const declarationWith = (withDocs: boolean): SheetMetamodelDeclaration => ({ ...BASE, declaration: withDocs ? { ...DECL, docs: DOCS } : DECL });

// §4 CI duty: export the docs-carrying archimate@2 row and resolve it through the metamodel resolver.
function resolverOf(): ReturnType<typeof createMetamodelResolver>["resolver"] {
  const exported = exportMetamodelRows([declarationWith(true)], { crypto: NODE_SHEET_CRYPTO_PORT });
  const resolved = createMetamodelResolver(exported.rows);
  expect([exported.ok, resolved.ok]).toEqual([true, true]);
  return resolved.resolver;
}
// §4: every attribute kind the profile's formal declarations carry (collection item kinds included).
function schemaKinds(): Set<string> {
  const kinds = new Set<string>();
  const walk = (s: unknown): void => {
    const r = s as Json;
    if (typeof r?.["kind"] !== "string") return;
    kinds.add(r["kind"] as string);
    walk(r["item"]);
  };
  const buckets = ["entityTypes", "portTypes", "relationTypes"].flatMap((b) => (DECL[b] ?? []) as readonly Json[]);
  for (const t of buckets) for (const a of (t["attributes"] ?? []) as readonly unknown[]) walk(a);
  return kinds;
}
// §4: every kind the decoded bundle actually exercises (recursing into collection items and struct fields).
function bundleKinds(bundle: PortableDiagramBundle): Set<string> {
  const kinds = new Set<string>();
  const walk = (v: unknown): void => {
    const r = v as Json;
    if (typeof r?.["kind"] !== "string") return;
    kinds.add(r["kind"] as string);
    if (r["kind"] === "collection") for (const i of (r["items"] ?? []) as readonly unknown[]) walk(i);
    if (r["kind"] === "struct") for (const f of Object.values((r["fields"] ?? {}) as Json)) walk(f);
  };
  const doc = bundle.document as unknown as Json;
  const records = ["entities", "relations", "ports"].flatMap((b) => Object.values((doc[b] ?? {}) as Json));
  for (const rec of records) for (const v of Object.values(((rec as Json)["attributes"] ?? {}) as Json)) walk(v);
  return kinds;
}
const txt = (v: unknown): boolean => typeof v === "string" && v.length > 0;
// M2: freezing must be deep — a shallow Object.freeze() leaves every nested map and array mutable, so each node is checked.
const isFrozenDeep = (v: unknown): boolean => v === null || typeof v !== "object" || (Object.isFrozen(v) && Object.values(v as Json).every(isFrozenDeep));
// §4: one entry of the sparse overlay carries prose only — never a formal label, enum, bound or required flag (D-09).
const proseOnly = (entries: readonly unknown[]): void => {
  for (const e of entries as Json[]) {
    expect(Object.keys(e).every((k) => k === "desc" || k === "avoid") && txt(e["desc"]) && (e["avoid"] === undefined || txt(e["avoid"]))).toBe(true);
  }
};

describe("sheet-ontology S8b archimate@2 sparse docs overlay (§4)", () => {
  it("keeps the §3.3(c) docs key order, UTF-16 ascending nested maps and the mandatory commonPatterns block", () => {
    expect(Object.keys(DOCS)).toEqual(KEYS);
    const sortedDeep = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(sortedDeep);
      else if (v !== null && typeof v === "object") {
        expect(Object.keys(v)).toEqual([...Object.keys(v)].sort()); Object.values(v).forEach(sortedDeep);
      }
    };
    Object.values(DOCS).forEach(sortedDeep);
    expect(DOCS["commonPatterns"]).toEqual(PATTERNS);
    expect(MATRIX.size).toBeGreaterThan(50);
  });

  it("composes the generated valueCodec/rowRules and re-pins tabTemplate.marker to the archimate@2 pin", () => {
    const generated = buildProfileDocs("generic@2")! as Json, tmpl = DOCS["tabTemplate"] as Json, marker = tmpl["marker"] as Json;
    expect([DOCS["valueCodec"], DOCS["rowRules"]]).toEqual([generated["valueCodec"], generated["rowRules"]]);
    expect(tmpl["header"]).toEqual(["type", "key", "value"]);
    expect(marker).toEqual(markerSchema(PIN));
    expect(buildArchimateDocs()).toEqual(DOCS);
    expect([isFrozenDeep(DOCS), isFrozenDeep(ARCHIMATE_V2_DOCS_OVERLAY)]).toEqual([true, true]);
  });

  it("fits the §4 large-profile budget: summary <= 240 chars, canonical docs YAML <= 8,000 UTF-16 chars", () => {
    expect([(DOCS["summary"] as string).length <= 240, stringifyYamlCell(DOCS).length <= 8_000]).toEqual([true, true]);
  });

  it("stays sparse over the 62 formal types, covers every pattern type and keeps every id inside the declaration", () => {
    const entities = DOCS["entityTypes"] as Json, relations = DOCS["relationTypes"] as Json;
    expect(Object.keys(entities).length).toBeLessThan(Math.min(17, ((DECL["entityTypes"] ?? []) as Json[]).length));
    for (const k of Object.keys(entities)) expect(idsOf("entityTypes").has(k)).toBe(true);
    for (const k of Object.keys(relations)) expect(idsOf("relationTypes").has(k)).toBe(true);
    for (const [k, d] of Object.entries(DOCS["constraints"] as Json)) expect(idsOf("constraints").has(k) && txt(d)).toBe(true);
    for (const c of PATTERNS) expect([c["source"], c["target"]].every((t) => Object.hasOwn(entities, t as string))).toBe(true);
    for (const c of PATTERNS) expect(Object.hasOwn(relations, c["relation"] as string) && txt(c["note"])).toBe(true);
    expect(Object.keys(DOCS["constraints"] as Json)).toHaveLength(2);
    for (const b of ["antiPatterns", "examples", "commonPatterns", "constraints"]) expect(Object.keys(DOCS[b] as Json).length).toBeGreaterThan(0);
    for (const a of DOCS["antiPatterns"] as Json[]) expect(["bad", "fix", "why"].every((k) => txt(a[k]))).toBe(true);
    proseOnly([...Object.values(entities), ...Object.values(relations)]);
  });

  it("keeps every commonPatterns tuple inside the formal archimate-3.2 relationship matrix (S8a MAJOR 1)", () => {
    const tuples = PATTERNS.map(tupleOf);
    for (const c of PATTERNS) expect(MATRIX.has(tupleOf(c))).toBe(true);
    expect(new Set(tuples).size).toBe(PATTERNS.length);
    expect(MATRIX.has("access|application-component|data-object")).toBe(true);
    expect(tuples).toEqual(expect.arrayContaining(["serving|business-service|business-actor", "realization|business-process|business-service"]));
    expect(tuples).not.toContain("serving|business-actor|business-service");
    // B2: the shipped example's own serving cell must run provider→consumer; the matrix tuple alone would not catch a flipped example.
    const rel = parseYamlCell((DOCS["examples"] as readonly Example[])[0]!.rows[5]![2]!);
    expect(rel.ok && rel.value).toEqual({ type: "serving", source: "entity:svc", target: "entity:actor" });
  });

  it("kind coverage: every docs.examples tab imports with zero errors and jointly covers every attribute kind (§4)", () => {
    const tmpl = DOCS["tabTemplate"] as Json, examples = DOCS["examples"] as readonly Example[], marker = tmpl["marker"] as Json;
    const resolver = resolverOf(), used = new Set<string>();
    for (const ex of examples) {
      expect([ex.rows.length >= 3, ex.rows.length <= 6]).toEqual([true, true]);
      const cell = parseYamlCell(ex.rows[0]![2]!); expect(cell.ok && cell.value).toEqual({ ...marker, documentId: expect.any(String) });
      const res = importSheetRowsToDiagram([tmpl["header"] as readonly string[], ...ex.rows], resolver);
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      expect(res.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      for (const k of bundleKinds(res.bundle)) used.add(k);
    }
    expect([...used].sort()).toEqual([...schemaKinds()].sort());
  });

  it("marker-only tab: the docs tabTemplate marker imports alone with zero errors (MINOR: not subsumed by populated tabs)", () => {
    const tmpl = DOCS["tabTemplate"] as Json, cell = stringifyYamlCell({ ...(tmpl["marker"] as Json), documentId: "document:marker-only" });
    const res = importSheetRowsToDiagram([tmpl["header"] as readonly string[], ["meta", "engram.diagram", cell]], resolverOf());
    expect(res.ok && res.diagnostics.filter((d) => d.severity === "error").length === 0).toBe(true);
  });

  it("M1: the S8a builder is not called while this module loads, so S9's registration cannot hit the OVERLAYS TDZ", async () => {
    const calls: string[] = [], mod = "../src/sheet-ontology/profile-docs.js";
    vi.resetModules(); vi.doMock(mod, () => ({ buildProfileDocs: (id: string) => (calls.push(id), buildProfileDocs(id)) }));
    await import("../src/sheet-ontology/archimate-docs-overlay.js"); expect(calls).toEqual([]); vi.doUnmock(mod); vi.resetModules();
  });

  it("digest stability: contentDiagramDigest(withDocs) === withoutDocs === pin.contentDigest (D-06)", () => {
    const withDocs = exportMetamodelRows([declarationWith(true)], { crypto: NODE_SHEET_CRYPTO_PORT });
    const withoutDocs = exportMetamodelRows([declarationWith(false)], { crypto: NODE_SHEET_CRYPTO_PORT });
    const a = parseMetamodelRows(withDocs.rows), b = parseMetamodelRows(withoutDocs.rows);
    expect([withDocs.ok, withoutDocs.ok, a.ok, b.ok]).toEqual([true, true, true, true]);
    const ca = classifyMetamodelRow(a.entries[0]!, NATIVE_DIAGRAM_PROFILE_PINS), cb = classifyMetamodelRow(b.entries[0]!, NATIVE_DIAGRAM_PROFILE_PINS);
    expect([ca.ok, cb.ok, ca.nativeStatus, ca.digest, cb.digest]).toEqual([true, true, "native-draft", PIN.contentDigest, PIN.contentDigest]);
    expect(a.entries[0]!.value["docs"]).toBeDefined();
    expect(canonicalJsonBytes(a.entries[0]!.value["docs"])).toBe(canonicalJsonBytes(DOCS));
    expect(Object.keys(a.entries[0]!.value["docs"] as Json)).toEqual(KEYS);
    expect(b.entries[0]!.value["docs"]).toBeUndefined();
  });
});
