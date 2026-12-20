import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { normalizeOntologyProfile, parseOntologyProfile, validateOntologyProfile } from "../../src/ontology-profile.js";
import { bundleProfileCanonical, verifyProfileBundle } from "../../src/profile-bundle.js";
import { parseFormatVersion } from "../../src/sheet-ontology/format-version.js";
import { checkItemUniqueness, checkProcessOperationId } from "../../src/manufactured/release.js";
import { loadManufacturedRegistry, MANUFACTURED_INDEX, resolveManufacturedRelease } from "../../src/manufactured/registry.js";

const path = "profiles/manufactured/0.1.0/profile.yaml";
const load = () => parseOntologyProfile(readFileSync(path, "utf8"), path);
const loadSemantics = () => JSON.parse(readFileSync("profiles/manufactured/0.1.0/semantics.json", "utf8"));
const loadManifest = () => JSON.parse(readFileSync("profiles/manufactured/0.1.0/manifest.json", "utf8"));

const expectedKeys: Record<string, { key: string[]; unique?: string[][] }> = {
  Item: { key: ["id"], unique: [["partNumber", "revision"]] },
  BomLine: { key: ["id"], unique: [["parentItemId", "findNumber"]] },
  Occurrence: { key: ["id"], unique: [["bomLineId", "index"]] },
  Feature: { key: ["id"], unique: [["itemId", "code"]] },
  Configuration: { key: ["id"], unique: [["rootItemId", "label"]] },
  Interface: { key: ["id"] },
  CharacteristicDef: { key: ["id"] },
  Requirement: { key: ["id"] },
  AssemblyPlan: { key: ["id"], unique: [["assemblyItemId", "label"]] },
  Operation: { key: ["id"], unique: [["planId", "sequence"]] },
  WorkCentre: { key: ["id"] },
  Annotation: { key: ["id"] },
  Characteristic: { key: ["id"] },
  Offer: { key: ["id"], unique: [["itemId", "supplier", "packQuantity", "asOfDate"]] },
  CostBasis: { key: ["id"] },
  Representation: { key: ["id"] },
};
const structuralDesign = ["Item", "BomLine", "Occurrence", "Feature", "Configuration", "Interface", "CharacteristicDef"];
const planTypes = new Set(["AssemblyPlan", "Operation", "WorkCentre", "Annotation"]);
const subjects = ["Item", "BomLine", "Occurrence", "Feature", "Interface", "Operation"];

it("declares the sixteen node types with exact keys", () => {
  const profile = load();
  expect(profile.id).toBe("manufactured");
  expect(parseFormatVersion(String(profile.version))).toEqual({ ok: true, tuple: [0, 1, 0] });
  expect(validateOntologyProfile(profile)).toEqual([]);
  expect(Object.keys(profile.node_types).sort()).toEqual(Object.keys(expectedKeys).sort());
  expect(Object.keys(profile.node_types)).toHaveLength(16);
  for (const [name, expected] of Object.entries(expectedKeys)) {
    const node = profile.node_types[name]!;
    expect(node.key).toEqual(expected.key);
    expect(node.unique).toEqual(expected.unique);
  }
  expect(Object.keys(profile.relation_types)).toHaveLength(47);
  expect(Object.keys(profile.data_model?.enums ?? {})).toHaveLength(23);
  expect(loadSemantics().partitions).toEqual({
    design: [...structuralDesign, "Requirement"],
    plan: [...planTypes],
    cost: ["Characteristic", "Offer", "CostBasis"],
    representation: ["Representation"],
  });
  expect(profile).not.toHaveProperty("views");
});

it("declares six about and six requirementAbout relations with single endpoints", () => {
  const rels = load().relation_types;
  for (const [prefix, source] of [["about", "Characteristic"], ["requirementAbout", "Requirement"]] as const) {
    const matched = Object.keys(rels).filter(k => k.startsWith(prefix)).sort();
    expect(matched).toEqual(subjects.map(s => prefix + s).sort());
    for (const s of subjects) {
      const rel = rels[prefix + s]!;
      expect(rel.source).toBe(source);
      expect(rel.target).toBe(s);
      expect(rel.cardinality).toEqual({ out: { min: 0, max: 1 }, in: { min: 0, max: "many" } });
    }
  }
  for (const [id, rel] of Object.entries(rels)) {
    expect(Array.isArray(rel.source), id + " source").toBe(false);
    expect(Array.isArray(rel.target), id + " target").toBe(false);
  }
});

it("refuses two items with the same part number and revision", () => {
  const itemNode = load().node_types.Item!;
  expect(itemNode.unique).toEqual([["partNumber", "revision"]]);
  const a = { id: "item-a", label: "Bracket A", partNumber: "PN-100", revision: "A", itemKind: "part", makeOrBuy: "buy" };
  const b = { id: "item-b", label: "Bracket A rev B", partNumber: "PN-100", revision: "B", itemKind: "part", makeOrBuy: "buy" };
  const dup = { id: "item-c", label: "Bracket dup", partNumber: "PN-100", revision: "A", itemKind: "part", makeOrBuy: "buy" };
  expect(checkItemUniqueness([a, b])).toEqual([]);
  expect(checkItemUniqueness([a, dup])).toEqual([
    expect.objectContaining({ code: "mfg-identity-duplicate", partNumber: "PN-100", revision: "A" }),
  ]);
});
it("no structural design type references a plan type", () => {
  const profile = load(), structural = new Set(structuralDesign);
  for (const typeName of structuralDesign) {
    const node = profile.node_types[typeName]!;
    expect(node.attributes?.some(a => a.name === "operationId")).toBe(false);
    for (const ref of node.references ?? []) {
      expect(planTypes.has(String(profile.relation_types[ref.relation]!.target)), `${typeName}.${ref.relation}`).toBe(false);
    }
  }
  for (const [id, rel] of Object.entries(profile.relation_types)) {
    if (structural.has(String(rel.source))) expect(planTypes.has(String(rel.target)), `${id} crosses to plan`).toBe(false);
  }
});

it("allows operationId only on process Requirement and Characteristic rows", () => {
  const profile = load();
  const withOpId = Object.entries(profile.node_types)
    .filter(([, n]) => n.attributes?.some(a => a.name === "operationId"))
    .map(([name]) => name).sort();
  expect(withOpId).toEqual(["Annotation", "Characteristic", "Representation", "Requirement"]);
  for (const nodeType of ["Requirement", "Characteristic"] as const) {
    expect(checkProcessOperationId(nodeType, { id: "r1", operationId: "op-1" })).toEqual([]);
    expect(checkProcessOperationId(nodeType, { id: "r2", itemId: "i-1" })).toEqual([]);
    expect(checkProcessOperationId(nodeType, { id: "r3", itemId: "i-1", operationId: "op-1" })).toEqual([
      expect.objectContaining({ code: "mfg-subject-arity" }),
    ]);
    expect(checkProcessOperationId(nodeType, { id: "r4" })).toEqual([
      expect.objectContaining({ code: "mfg-subject-arity" }),
    ]);
  }
  expect(checkProcessOperationId("Item", { id: "i-1", operationId: "op-1" })).toEqual([
    expect.objectContaining({ code: "mfg-operation-id-scope" })]);
  expect(checkProcessOperationId("Item", { id: "i-2" })).toEqual([]);
  expect(checkProcessOperationId("BomLine", { id: "bl-1", operationId: "op-1" })).toEqual([
    expect.objectContaining({ code: "mfg-operation-id-scope", subjectRef: "BomLine" })]);
});

it("resolves the release only under its exact pin and digest", () => {
  const profile = load();
  const manifest = loadManifest();
  const nativeDigest = normalizeOntologyProfile(profile).profile_hash;
  expect(manifest.nativePin).toEqual({ id: "manufactured", version: "0.1.0", contentDigest: nativeDigest });
  expect(existsSync("profiles/manufactured/0.1.0/bundle.json")).toBe(false);
  const bundled = bundleProfileCanonical(profile);
  expect(bundled.ok).toBe(true);
  if (!bundled.ok) return;
  expect(verifyProfileBundle(bundled.bundle)).toEqual({
    ok: true, schema: "engram.profile-bundle/0.1.0", digest: manifest.nativeBundleDigest,
  });
  const manifestDigest = MANUFACTURED_INDEX[0].sha256;
  const pins = { nativeDigest, manifestDigest, bundleDigest: manifest.bundleDigest };
  const claim = { namespace: "engram", ref: "manufactured@0.1.0", digest: nativeDigest };
  const trust = { model: pins, snapshot: { ...pins } };
  const resolved = resolveManufacturedRelease(trust, claim);
  expect(resolved.entry.pin).toStrictEqual(claim);
  expect(resolved.admission.admitted).toBe(false);
  expect(loadManufacturedRegistry(process.cwd()).registryDigest).toBe(manifestDigest);
  expect(() => resolveManufacturedRelease(trust, { ...claim, digest: "0".repeat(64) })).toThrow();
  expect(() => resolveManufacturedRelease(trust, { ...claim, ref: "manufactured@0.1.1" })).toThrow();
  expect(() => resolveManufacturedRelease(trust, { ...claim, namespace: "other" })).toThrow();
  expect(() => resolveManufacturedRelease({ model: { ...pins, bundleDigest: "0".repeat(64) }, snapshot: pins }, claim)).toThrow();
});
