import { describe, expect, it } from "vitest";
import { DIAGRAM_SEMANTIC_SCHEMA, DIAGRAM_VIEW_SCHEMA, DIAGRAM_VIEW_SCHEMA_V2 } from "../src/ontology-guardian/diagram-schemas.js";
import { readMarker } from "../src/sheet-ontology/diagram-import-values.js";
import type { DecodedRow, Mk } from "../src/sheet-ontology/diagram-import-rows.js";
import { resolveSheetSchema0xy, resolveSheetSelector, SHEET_SCHEMA_ALIASES, SHEET_SCHEMA_FAMILY, SHEET_SCHEMA_PORTS, type SheetSelector } from "../src/sheet-ontology/sheet-schema-aliases.js";

const admit = (selector: SheetSelector) => {
  const res = resolveSheetSelector(selector);
  if (!res.ok) throw new Error(`expected ${selector.family}:${selector.spelling} to resolve, got ${res.code}`);
  return res;
};
const okView = (spelling: string) => admit({ family: "view", spelling });
const mk: Mk = (code, subjectRef, message, path = "", row = 2) => ({ origin: "engram", severity: "error", code, nativeCode: code, path, subjectRef, message, row, column: 2 });
/** The one format marker import stage 5 accepts, carrying the candidate semantic pair verbatim. */
const markerOf = (schemaVersion: unknown): DecodedRow => ({ cells: [], row: 2, type: "meta", key: "engram.diagram",
  value: { format: "engram.sheet-diagram/1", documentId: "document:demo", metamodel: "graph", ref: "1", revision: 1, schemaVersion } });

describe("sheet-schema-aliases selector resolution (P3)", () => {
  it.each([null, 42, { family: "view", spelling: "0.3.0", digest: 123 }])("refuses malformed selectors: %j", (selector) => {
    expect(resolveSheetSchema0xy(selector as never)).toBeUndefined();
  });

  it("only resolves the exact current selector in its own family", () => {
    const view = resolveSheetSchema0xy({ family: "view", spelling: "0.3.0" });
    const semantic = resolveSheetSchema0xy({ family: "semantic", spelling: "0.2.0" });
    expect(view?.schema.$id).toBe("engram:diagram-view-schema/0.3.0");
    expect(semantic?.schema.$id).toBe("engram:diagram-semantic-schema/0.2.0");
    expect(resolveSheetSchema0xy({ family: "view", spelling: "0.3.0", digest: `sha256:${view!.digest}` })).toBe(view);
    expect(resolveSheetSchema0xy({ family: "view", spelling: "0.3.0", digest: semantic!.digest })).toBeUndefined();
    expect(resolveSheetSchema0xy({ family: "semantic", spelling: "0.3.0" })).toBeUndefined();
    expect(resolveSheetSchema0xy({ family: "view", spelling: "0.2.0" })).toBeUndefined();
    expect(resolveSheetSchema0xy({ family: "view", spelling: "0.3.1" })).toBeUndefined();
    expect(resolveSheetSchema0xy({ family: "view", spelling: "0.3.0", canonical: "0.2.0" })).toBeUndefined();
  });
  it("resolves the baseline semantic pair and both view selectors from the selector alone, with no format input", () => {
    // No format marker is ever an input: `resolveSheetSelector` reads the selector and nothing else.
    expect([admit({ family: "semantic", spelling: "1.1" }), okView("2")].map((b) => [b.spelling, b.coordinate])).toEqual([["1.1", "0.1.0"], ["2", "0.2.0"]]);
    expect(["1", "2", "0.1.0", "0.2.0"].map((s) => okView(s).coordinate)).toEqual(["0.1.0", "0.2.0", "0.1.0", "0.2.0"]);
  });

  it("readMarker admits the baseline pair under the /1 marker and refuses every non-integer pair there", () => {
    expect(readMarker(markerOf({ major: 1, minor: 1 }), mk).ok).toBe(true);
    const reading = (sv: unknown) => { const read = readMarker(markerOf(sv), mk); return read.ok ? "admitted" : read.diagnostics.map((d) => d.path).join(","); };
    // §1.2 #18 integer guard first: quoted, array and string-minor pairs never reach the alias lookup.
    expect([{ major: "1", minor: "1" }, { major: [1], minor: [1] }, { major: 0, minor: "1.0" }, { major: 2, minor: 0 }].map(reading)).toEqual(Array(4).fill("/schemaVersion"));
  });

  it("carries the exact source schema digest and original identity of the governed schemas", () => {
    // §1 P2 grammar: the verbatim governed digest rendered as `sha256:`+hex; a refused table would leave no binding at all.
    expect(SHEET_SCHEMA_ALIASES.bindings.map((b) => b.digest)).toEqual([DIAGRAM_SEMANTIC_SCHEMA.digest, DIAGRAM_VIEW_SCHEMA.digest, DIAGRAM_VIEW_SCHEMA_V2.digest].map((digest) => `sha256:${digest}`));
    expect(["1", "2"].map((s) => okView(s).original)).toEqual(["engram:diagram-view-schema/1", "engram:diagram-view-schema/2"]);
    expect(admit({ family: "semantic", spelling: "1.1" })).toMatchObject({ spelling: "1.1", coordinate: "0.1.0", version: "0.1.0" });
    expect([Object.isFrozen(SHEET_SCHEMA_ALIASES), Object.isFrozen(SHEET_SCHEMA_ALIASES.bindings)]).toEqual([true, true]);
  });

  it("refuses an embedded digest that is not the exact source view-schema digest", () => {
    expect(resolveSheetSelector({ family: "view", spelling: "2", digest: DIAGRAM_VIEW_SCHEMA.digest })).toEqual({ ok: false, code: "pin-mismatch" });
    // The wired ports verify the digest: an always-true stub would admit this cross-schema pin.
    expect(SHEET_SCHEMA_ALIASES.resolve({ family: SHEET_SCHEMA_FAMILY, namespace: "view", legacy: "1", digest: DIAGRAM_VIEW_SCHEMA_V2.digest }, SHEET_SCHEMA_PORTS)).toEqual({ ok: false, code: "pin-mismatch" });
    // Its own digest names the same schema in either spelling: the guardian's bare hex or the registry's `sha256:`+hex.
    expect([DIAGRAM_VIEW_SCHEMA_V2.digest, `sha256:${DIAGRAM_VIEW_SCHEMA_V2.digest}`].map((digest) => resolveSheetSelector({ family: "view", spelling: "2", digest }).ok)).toEqual([true, true]);
    expect(SHEET_SCHEMA_ALIASES.resolve({ family: SHEET_SCHEMA_FAMILY, namespace: "view", legacy: "1", digest: `sha256:${DIAGRAM_VIEW_SCHEMA_V2.digest}` }, SHEET_SCHEMA_PORTS)).toEqual({ ok: false, code: "pin-mismatch" });
  });

  it("refuses unknown selectors with a closed code", () => {
    expect(["3", "0.3.0", "", "1.1", "2.0"].map((spelling) => resolveSheetSelector({ family: "view", spelling }))).toEqual(Array(5).fill({ ok: false, code: "unknown-alias" }));
    expect(["2.0", "1.2", "1.5", "0.1.0.0", "1"].map((spelling) => resolveSheetSelector({ family: "semantic", spelling }))).toEqual(Array(5).fill({ ok: false, code: "unknown-alias" }));
  });

  it("refuses conflicting selectors: the source pair says 1.1 while the canonical spelling says 0.2.0", () => {
    // §1 P2 fix r1: a candidate tuple restates the binding's SOURCE tuple ([1,1] for "1.1"), never its target ([0,1,0]).
    expect(SHEET_SCHEMA_ALIASES.resolve({ family: SHEET_SCHEMA_FAMILY, namespace: "semantic", legacy: "1.1", tuple: [1, 1] }, SHEET_SCHEMA_PORTS)).toMatchObject({ ok: true, coordinate: "0.1.0" });
    expect(SHEET_SCHEMA_ALIASES.resolve({ family: SHEET_SCHEMA_FAMILY, namespace: "semantic", legacy: "1.1", tuple: [0, 1, 0] }, SHEET_SCHEMA_PORTS)).toEqual({ ok: false, code: "conflicting-fields" });
    expect(resolveSheetSelector({ family: "semantic", spelling: "1.1", canonical: "0.2.0" })).toEqual({ ok: false, code: "conflicting-fields" });
    expect(resolveSheetSelector({ family: "semantic", spelling: "1.1", canonical: "0.1.0" })).toMatchObject({ ok: true, coordinate: "0.1.0" });
    expect(resolveSheetSelector({ family: "view", spelling: "2", canonical: "0.1.0" })).toEqual({ ok: false, code: "conflicting-fields" });
    expect(resolveSheetSelector({ family: "view", spelling: "2", canonical: "0.2.0" })).toMatchObject({ ok: true, coordinate: "0.2.0" });
  });
});
