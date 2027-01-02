import { ARCHI_0_2_0 } from "../src/ontology-guardian/archi-profile.js";
import { ARCHI_0_3_0 } from "../src/ontology-guardian/archi2-profile.js";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import type { NativeAttributeSchema, NativeSemanticDocument, NativeViewDocument } from "../src/ontology-guardian/diagram-native-types.js";
import type { DiagramProfileProjection } from "../src/ontology-guardian/digests.js";
import * as nodeEntry from "../src/sheet-ontology/index.js";
import type { MetamodelResolver, PortableDiagramBundle, ResolvedMetamodel, SheetTab } from "../src/sheet-ontology/types.js";
import type * as browserModule from "../src/sheet-ontology-browser.js";
import { browserEntrySurface } from "./helpers/sheet-ontology-browser-surface.js";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import { contentDiagramPreimage } from "../src/ontology-guardian/digests.js";
import { ARCHIMATE_0_3_0, GENERIC_0_3_0, UML_0_3_0 } from "../src/ontology-guardian/diagram-profiles.js";
import { BPMN_BUNDLE_0_3_0 } from "../src/bpmn-profile/bundle.js";

// S9b: the browser entry must be the Node entry, minus `node:crypto` and minus the XSD surface.
// Parity is asserted on every public operation that consumes the port — the metamodel path
// (`exportMetamodelRows` recomputes each declared `contentDigest`, `createMetamodelResolver` classifies
// each row against its pin) and the diagram codec (`m2`). The Node side uses `node:crypto`, the browser
// side a host port, so agreement is a cross-implementation proof. M2: an absent bundle fails, never skips.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BUNDLE = join(ROOT, "dist/sheet-ontology-browser.js");
if (!existsSync(BUNDLE)) throw new Error("the browser bundle is absent: run `npm run build:bundles`");
const entry = (await import(/* @vite-ignore */ pathToFileURL(BUNDLE).href)) as typeof browserModule;

/** The host port the add-on supplies: synchronous, total, no Web Crypto. */
const PORT = { sha256Hex: (text: string): string => createHash("sha256").update(text, "utf8").digest("hex") };
const NODE = nodeEntry.NODE_SHEET_CRYPTO_PORT;
/** The published vectors of m1: SHA-256 of the empty string and of `abc`. */
const EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

const TEXT: NativeAttributeSchema = { name: "name", kind: "text", required: true, maxLength: 200 };
const WEIGHT: NativeAttributeSchema = { name: "weight", kind: "quantity", units: ["unit"] };
const HEX_A = "aa".repeat(32), HEX_B = "bb".repeat(32);
const CAMERA = { x: 0, y: 0, zoom: 1 };
const MINI: ResolvedMetamodel = {
  metamodel: "mini", ref: "1.0.0", profileId: "mini@1", contentDigest: HEX_A, sheetColumns: [], mapping: [],
  baseRef: null, nativeStatus: "native",
  pin: { metamodel: "mini", ref: "1.0.0", profileId: "mini@1", lifecycle: "draft", contentDigest: HEX_A, artifactDigest: HEX_B, engramPackageVersion: "0.0.0-test" },
  projection: { profile: "mini@1", completeness: "complete",
    entityTypes: [{ id: "node", label: "Node", attributes: [TEXT, WEIGHT] }, { id: "store", label: "Store", attributes: [TEXT, WEIGHT] }],
    portTypes: [{ id: "p", label: "P", attributes: [] }],
    relationTypes: [{ id: "link", label: "Link", direction: "directed",
      roles: [{ role: "source", cardinality: { min: 1, max: 1 }, targets: ["entity"] }, { role: "target", cardinality: { min: 1, max: 1 }, targets: ["entity"] }],
      attributes: [{ name: "mode", kind: "enum", values: ["read", "write"] }] }],
    constraints: [], limits: {} } as DiagramProfileProjection,
};
const RESOLVER: MetamodelResolver = {
  resolve: (metamodel, ref) => (metamodel === MINI.metamodel && ref === MINI.ref ? MINI : null),
  resolveByProfileId: (profileId) => (profileId === MINI.profileId ? [MINI] : []),
  listPins: () => nodeEntry.NATIVE_DIAGRAM_PROFILE_PINS,
};
const DOCUMENT: NativeSemanticDocument = { documentId: "document:demo", schemaVersion: { major: 1, minor: 1 }, revision: 1, profileRefs: ["mini@1"],
  typeDefinitions: {}, entities: {
    "entity:a": { id: "entity:a", profile: "mini@1", type: "node", attributes: { name: { kind: "text", value: "A" } } },
    "entity:b": { id: "entity:b", profile: "mini@1", type: "store", attributes: { name: { kind: "text", value: "B" } } },
  }, relations: {}, ports: {}, resources: {}, extensions: [] };
const VIEW: NativeViewDocument = { viewId: "main", semanticDocumentId: "document:demo", revision: 1,
  entityOccurrences: {
    a: { id: "a", entity: "entity:a", geometry: { x: 0, y: 0, width: 10, height: 10 } },
    b: { id: "b", entity: "entity:b", geometry: { x: 20, y: 0, width: 10, height: 10 } },
  }, relationOccurrences: {}, portOccurrences: {}, groups: {}, filters: [],
  presentation: { camera: CAMERA, diagram: { contractPin: { id: "diagram-presentation", version: "1", contentDigest: HEX_B },
    entities: { a: { form: "card", text: { title: "A" } } }, legends: {}, categoryTokens: [] } } } as NativeViewDocument;

describe("sheet-ontology browser entry", () => {
  const browser = entry.createSheetOntologyBrowser(PORT);
  const mine = browser.buildNativeMetamodelRows();
  const theirs = nodeEntry.buildNativeMetamodelRows({ crypto: NODE });
  const rows: readonly (readonly string[])[] = mine.rows;
  /** B1: the derived surface, read from the sources the bundle was built from, never a hand-kept list. */
  const surface = browserEntrySurface(ROOT);

  it("exposes no factory-bound operation unbound (B1)", () => {
    // Every operation that carries the port is reachable only through the factory, bound to the validated
    // port. The names come from `SheetOntologyBrowser`, so a new port-carrying operation is covered the day
    // it is bound rather than the day someone remembers to add it here.
    expect(surface.factory.length, "the derivation found no factory operation").toBeGreaterThan(0);
    for (const name of surface.factory) {
      expect(Object.hasOwn(entry, name), `${name} is exposed unbound`).toBe(false);
      expect(typeof (browser as unknown as Record<string, unknown>)[name], `${name} is not bound by the factory`).toBe("function");
    }
    // The pure surface stays: parsing and serialising hash nothing.
    expect(typeof entry.parseMetamodelRows).toBe("function");
    expect(typeof entry.stringifyYamlCell).toBe("function");
  });

  it("exports the same metamodel tab as the Node entry", () => {
    expect(mine.ok).toBe(true);
    expect(mine.diagnostics).toEqual(theirs.diagnostics);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows).toEqual(theirs.rows);
    expect(mine.stats).toEqual(theirs.stats);
    // B2: the pins, whose skeleton artefact digests are precomputed in the bundle, are the Node constants.
    expect(browser.nativeProfilePins).toEqual(nodeEntry.NATIVE_DIAGRAM_PROFILE_PINS);
  });

  it("resolves the same pins and classifications", () => {
    const nodeResolver = nodeEntry.createMetamodelResolver(rows, undefined, NODE);
    const browserResolver = browser.createMetamodelResolver(rows);
    expect(browserResolver.ok).toBe(nodeResolver.ok);
    expect(browserResolver.rows).toBe(nodeResolver.rows);
    expect(browserResolver.diagnostics).toEqual(nodeResolver.diagnostics);
    const pins = nodeResolver.resolver.listPins();
    expect(browserResolver.resolver.listPins()).toEqual(pins);
    expect(pins.length).toBeGreaterThan(0);
    const probe = pins[0]!;
    const sample = browserResolver.resolver.resolve(probe.metamodel, probe.ref);
    // Recomputing the digest through the host port must not turn a native pin into `modified`.
    expect(sample?.nativeStatus.startsWith("native")).toBe(true);
    expect(sample).toEqual(nodeResolver.resolver.resolve(probe.metamodel, probe.ref));
    expect(browserResolver.resolver.resolveByProfileId(probe.profileId)).toEqual(nodeResolver.resolver.resolveByProfileId(probe.profileId));
  });

  it("verifies the same canonical bytes through the browser and Node exact readers", () => {
    const hashed: string[] = [];
    const bound = entry.createSheetOntologyBrowser({
      sha256Hex: (text) => { hashed.push(text); return PORT.sha256Hex(text); },
    });
    hashed.length = 0;
    for (const [metamodel, profile] of [
      ["generic", GENERIC_0_3_0], ["archimate", ARCHIMATE_0_3_0], ["uml", UML_0_3_0], ["bpmn", BPMN_BUNDLE_0_3_0.profile],
      ["archi", ARCHI_0_2_0], ["archi", ARCHI_0_3_0],
    ] as const) {
      const claim = { metamodel, namespace: "engram", ref: String(profile.declaration.version) };
      const content = canonicalBytes(contentDiagramPreimage({
        ...profile.declaration, profile: String(profile.declaration.id),
      } as DiagramProfileProjection));
      const declaration = canonicalBytes(profile.declaration);
      const expected = nodeEntry.resolveNativeExactPin0xy(claim, NODE, { content, declaration });
      expect(expected).toMatchObject({ ok: true, kind: "verified" });
      expect(bound.resolveNativeExactPin0xy(claim, { content, declaration })).toEqual(expected);
      expect(hashed.splice(0)).toEqual([content, declaration]);
    }
  });

  it("validates the same workbook tabs", () => {
    const tabs: readonly SheetTab[] = [{ name: nodeEntry.METAMODELS_TAB, rows }];
    expect(browser.validateWorkbookTabs(tabs, browser.createMetamodelResolver(rows).resolver)).toEqual(
      nodeEntry.validateWorkbookTabs(tabs, nodeEntry.createMetamodelResolver(rows, undefined, NODE).resolver),
    );
  });

  it("runs the diagram codec through the factory-bound operations (m2)", () => {
    const bundle: PortableDiagramBundle = { document: DOCUMENT, view: VIEW };
    const exported = browser.exportDiagramToSheetRows(bundle, RESOLVER);
    const nodeExport = nodeEntry.exportDiagramToSheetRows(bundle, RESOLVER, { crypto: NODE });
    expect(exported.ok, JSON.stringify(exported.diagnostics).slice(0, 600)).toBe(true);
    expect(exported).toEqual(nodeExport);
    const imported = browser.importSheetRowsToDiagram(exported.rows, RESOLVER);
    const nodeImport = nodeEntry.importSheetRowsToDiagram(nodeExport.rows, RESOLVER, { crypto: NODE });
    expect(imported.ok, JSON.stringify(imported.diagnostics).slice(0, 600)).toBe(true);
    expect(imported).toEqual(nodeImport);
    if (imported.ok) expect(imported.bundle.document).toEqual(DOCUMENT);
  });

  it("validates the host port against the published SHA-256 vectors (m1)", () => {
    const refuse = (port: unknown): (() => unknown) => () => entry.createSheetOntologyBrowser(port as never);
    expect(() => entry.requireSheetCryptoPort(PORT)).not.toThrow();
    expect(refuse(undefined)).toThrow(/sheet-crypto-port-missing/);
    expect(refuse({})).toThrow(/sheet-crypto-port-missing/);
    expect(refuse({ sha256Hex: () => "" })).toThrow(/sheet-crypto-port-invalid/);
    expect(refuse({ sha256Hex: async () => EMPTY })).toThrow(/sheet-crypto-port-invalid/);
    // 64 lowercase hex digits are not a digest: the empty-string vector decides.
    expect(refuse({ sha256Hex: () => "0".repeat(64) })).toThrow(/sheet-crypto-port-invalid/);
    // Nor is a port right on the empty string alone: one ASCII vector must agree too.
    expect(refuse({ sha256Hex: (text: string) => (text === "" ? EMPTY : "0".repeat(64)) })).toThrow(/sheet-crypto-port-invalid/);
    expect(refuse({ sha256Hex: (text: string) => (text === "" ? ABC : EMPTY) })).toThrow(/sheet-crypto-port-invalid/);
  });
});
