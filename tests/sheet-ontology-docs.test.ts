import { describe, expect, it } from "vitest";
import { ARCHI_V1 } from "../src/ontology-guardian/archi-profile.js";
import { GOVERNED_PROFILES } from "../src/ontology-guardian/diagram-profiles.js";
import { buildProfileDocs } from "../src/sheet-ontology/profile-docs.js";
import { NATIVE_DIAGRAM_PROFILE_PINS } from "../src/sheet-ontology/metamodel-pins.js";
import { NODE_SHEET_CRYPTO_PORT } from "../src/sheet-ontology/node-crypto.js";
import { exportMetamodelRows } from "../src/sheet-ontology/metamodel-export.js";
import type { SheetMetamodelDeclaration } from "../src/sheet-ontology/metamodel-export.js";
import { classifyMetamodelRow, createMetamodelResolver, parseMetamodelRows } from "../src/sheet-ontology/metamodel-rows.js";
import { importSheetRowsToDiagram } from "../src/sheet-ontology/diagram-import.js";
import { canonicalJsonBytes } from "../src/sheet-ontology/yaml-cell.js";
import { stringifyYamlCell } from "../src/sheet-ontology/yaml-emit.js";
import type { PortableDiagramBundle, SheetDiagnostic } from "../src/sheet-ontology/types.js";

// S8a RED (SPEC_EVOL §4, D-06, D-09): the generated docs builder — valueCodec
// generated from the §3.2 bijection (zero drift), overlays for generic@2,
// uml@2, archi@1 (archimate@2 is lot S8b), self-tested examples (zero-error
// import + joint kind coverage) and the digest-stability proof: `docs` never
// enters P-CONTENT-DIAGRAM.

type Json = Record<string, unknown>;
const COMPACT = ["generic@2", "uml@2", "archi@1"] as const;

/** §3.2 truth the generated docs.valueCodec must equal exactly (D-09 zero drift). */
const VALUE_CODEC: Readonly<Record<string, string>> = {
  boolean: "Bare true or false.",
  collection: "YAML sequence [a, b] (decoded by item schema).",
  date: 'Double-quoted ISO string ("2026-12-07").',
  endpoints: "Distinct non-reserved binary roles as <role>: <target>; else endpoints: [{ role, target }]. Never write direction.",
  quantity: "Flow map { value: 5, unit: min } (finite decimal numbers; no .inf/.nan/0x/0o).",
  struct: "Mapping { type: <typedefId>, fields: { <field>: <value> } }.",
  text_enum_reference: 'YAML string; quote if number/bool/null-looking ("123", "true").',
  unknownAttr: "Explicit { $kind: <kind>, ... } required; bare values refused.",
};

const declarationOf = (p: string): Json =>
  (p === "archi@1" ? ARCHI_V1.declaration : GOVERNED_PROFILES[p]!.declaration) as Json;
const pinOf = (p: string) => NATIVE_DIAGRAM_PROFILE_PINS.find((x) => x.profileId === p)!;

/** §4: every attribute kind the profile's formal declarations carry (collection item kinds included). */
function schemaKinds(declaration: Json): Set<string> {
  const kinds = new Set<string>();
  const walk = (s: unknown): void => { const r = s as Json; if (typeof r?.["kind"] !== "string") return; kinds.add(r["kind"]); walk(r["item"]); };
  for (const bucket of ["entityTypes", "portTypes", "relationTypes"] as const) {
    for (const t of (declaration[bucket] ?? []) as readonly unknown[]) for (const a of ((t as Json)["attributes"] ?? []) as readonly unknown[]) walk(a);
  }
  return kinds;
}

/** §4: every kind the decoded bundle actually exercises (recursing into collection items and struct fields). */
function bundleKinds(bundle: PortableDiagramBundle): Set<string> {
  const kinds = new Set<string>();
  const walk = (v: unknown): void => {
    const r = v as Json;
    if (typeof r?.["kind"] !== "string") return;
    kinds.add(r["kind"]);
    if (r["kind"] === "collection") for (const i of (r["items"] ?? []) as readonly unknown[]) walk(i);
    if (r["kind"] === "struct") for (const f of Object.values((r["fields"] ?? {}) as Json)) walk(f);
  };
  const doc = bundle.document as unknown as Json;
  for (const bucket of ["entities", "relations", "ports"] as const) {
    for (const record of Object.values((doc[bucket] ?? {}) as Json)) for (const v of Object.values(((record as Json)["attributes"] ?? {}) as Json)) walk(v);
  }
  return kinds;
}

/** §4 CI duty: export the docs-carrying native metamodel row and resolve it (digest re-checked by the export). */
function resolverOf(profileId: string): ReturnType<typeof createMetamodelResolver>["resolver"] {
  const pin = pinOf(profileId);
  const exported = exportMetamodelRows([{ metamodel: pin.metamodel, ref: pin.ref, profileId, contentDigest: pin.contentDigest, declaration: { ...declarationOf(profileId), docs: buildProfileDocs(profileId) } }], { crypto: NODE_SHEET_CRYPTO_PORT });
  expect(exported.ok).toBe(true);
  const resolved = createMetamodelResolver(exported.rows);
  expect(resolved.ok).toBe(true);
  return resolved.resolver;
}

describe("sheet-ontology S8a generated docs (§4)", () => {
  it("valueCodec docs: generated from §3.2, identical for every profile (D-09 zero drift)", () => {
    for (const p of COMPACT) {
      const docs = buildProfileDocs(p)! as Json;
      expect(docs["valueCodec"]).toEqual(VALUE_CODEC);
      expect(Object.keys(docs["valueCodec"] as Json)).toEqual(Object.keys(VALUE_CODEC));
    }
  });

  it("keeps the §3.3(c) docs key order with UTF-16 ascending nested maps", () => {
    for (const p of COMPACT) {
      const docs = buildProfileDocs(p)! as Json;
      expect(Object.keys(docs)).toEqual(["summary", "valueCodec", "tabTemplate", "rowRules", "entityTypes", "relationTypes", ...(p === "archi@1" ? ["commonPatterns"] : []), "constraints", "examples", "antiPatterns"]);
      const sorted = (o: object): void => expect(Object.keys(o)).toEqual([...Object.keys(o)].sort());
      sorted(docs["valueCodec"] as object);
      sorted(docs["entityTypes"] as object);
      sorted(docs["relationTypes"] as object);
      sorted(docs["constraints"] as object);
      const tmpl = docs["tabTemplate"] as Json;
      sorted(tmpl);
      sorted(tmpl["marker"] as object);
      for (const bucket of [docs["entityTypes"], docs["relationTypes"]] as Json[]) for (const v of Object.values(bucket)) sorted(v as object);
      for (const ex of docs["examples"] as Json[]) sorted(ex);
      for (const a of docs["antiPatterns"] as Json[]) sorted(a);
      for (const c of (docs["commonPatterns"] as Json[] | undefined) ?? []) sorted(c);
    }
  });

  it("pins tabTemplate.marker to the native (metamodel, ref); profiles without an overlay stay null (S8b boundary)", () => {
    for (const p of COMPACT) {
      const pin = pinOf(p), tmpl = (buildProfileDocs(p)! as Json)["tabTemplate"] as Json;
      expect(tmpl["header"]).toEqual(["type", "key", "value"]);
      expect((tmpl["marker"] as Json)["metamodel"]).toBe(pin.metamodel);
      expect((tmpl["marker"] as Json)["ref"]).toBe(pin.ref);
    }
    expect(buildProfileDocs("archimate@2")).toBeNull();
    expect(buildProfileDocs("bpmn@2")).toBeNull();
  });

  it("fits the §4 compact budget: summary <= 240 chars, canonical docs YAML <= 4,000 UTF-16 chars", () => {
    for (const p of COMPACT) {
      const docs = buildProfileDocs(p)! as Json;
      expect((docs["summary"] as string).length).toBeLessThanOrEqual(240);
      expect(stringifyYamlCell(docs).length).toBeLessThanOrEqual(4_000);
    }
  });

  it("digest stability: contentDiagramDigest(withDocs) === withoutDocs === pin.contentDigest (D-06)", () => {
    for (const p of COMPACT) {
      const pin = pinOf(p), base = declarationOf(p), docs = buildProfileDocs(p)!;
      expect(docs).not.toBeNull();
      const decl = (withDocs: boolean): SheetMetamodelDeclaration => ({ metamodel: pin.metamodel, ref: pin.ref, profileId: p, contentDigest: pin.contentDigest, declaration: withDocs ? { ...base, docs } : base });
      const withDocs = exportMetamodelRows([decl(true)], { crypto: NODE_SHEET_CRYPTO_PORT });
      const withoutDocs = exportMetamodelRows([decl(false)], { crypto: NODE_SHEET_CRYPTO_PORT });
      expect(withDocs.ok).toBe(true);
      expect(withoutDocs.ok).toBe(true);
      const a = parseMetamodelRows(withDocs.rows), b = parseMetamodelRows(withoutDocs.rows);
      expect(a.ok).toBe(true);
      expect(b.ok).toBe(true);
      const ca = classifyMetamodelRow(a.entries[0]!, NATIVE_DIAGRAM_PROFILE_PINS);
      const cb = classifyMetamodelRow(b.entries[0]!, NATIVE_DIAGRAM_PROFILE_PINS);
      expect(ca.ok).toBe(true);
      expect(cb.ok).toBe(true);
      expect(ca.nativeStatus).toBe("native-draft");
      expect(ca.digest).toBe(pin.contentDigest);
      expect(cb.digest).toBe(ca.digest);
      expect(a.entries[0]!.value["docs"]).toBeDefined();
      expect(canonicalJsonBytes(a.entries[0]!.value["docs"])).toBe(canonicalJsonBytes(docs));
      expect(b.entries[0]!.value["docs"]).toBeUndefined();
    }
  });

  it("kind coverage per profile: every docs.examples tab imports with zero errors and jointly covers every attribute kind (§4)", () => {
    for (const p of COMPACT) {
      const docs = buildProfileDocs(p)! as Json, resolver = resolverOf(p);
      const examples = docs["examples"] as readonly { readonly rows: readonly (readonly string[])[]; readonly title: string }[];
      expect(examples.length).toBeGreaterThanOrEqual(1);
      const used = new Set<string>();
      for (const ex of examples) {
        expect(ex.rows.length).toBeGreaterThanOrEqual(3);
        expect(ex.rows.length).toBeLessThanOrEqual(6);
        const header = (docs["tabTemplate"] as Json)["header"] as readonly string[];
        const res = importSheetRowsToDiagram([header, ...ex.rows], resolver);
        expect(res.ok).toBe(true);
        if (!res.ok) continue;
        expect(res.diagnostics.filter((d: SheetDiagnostic) => d.severity === "error")).toEqual([]);
        for (const k of bundleKinds(res.bundle)) used.add(k);
      }
      expect([...used].sort()).toEqual([...schemaKinds(declarationOf(p))].sort());
    }
  });
});
