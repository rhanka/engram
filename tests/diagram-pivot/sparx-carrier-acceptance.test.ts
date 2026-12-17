// L7 — the D6 acceptance suite (V1–V3) over written XMI and OEF files: round trip, scripted edits, faults.
// Both writers are opt-in, so every fixture here asks for its carrier (D6, D7 lot L7).
import { expect, it } from "vitest";
import { writeXmi, type XmiWriteInput, type XmiWriteResult } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { projectOef, type OefProjectionResult } from "../../src/diagram-pivot/oef/oef-map.js";
import { writeOefProjection, type OefWriteResult } from "../../src/diagram-pivot/oef/oef-write.js";
import { syntheticOefXml } from "../../src/diagram-pivot/oef/oef-gate-witnesses.js";
import { sparxVerifyAgainst } from "../../src/diagram-pivot/sparx-verify-against.js";

const enc = new TextEncoder(), dec = new TextDecoder(), prov = { origin: "manual" } as const;
const entry = (subject: string, kind: "entity" | "relation", fields: object, provenance: object = {}) => ({ subject, kind, fields, provenance }) as never;
const LONG = `A name far longer than any tag value EA prints ${"x".repeat(300)}`;
const TAGS = { "taggedValues#zeta,,0": prov, "taggedValues#alpha,,0": prov };

/** V1's fixture: an apostrophe name, one element in two diagrams, an over-long name, no stereotype facet
 * on the tagged record, and tagged values the facet leaves unsorted. */
function model(): XmiWriteInput {
  return {
    profile: "archimate@2",
    elements: [
      { entity: "el-1", profile: "archimate@2", type: "application-component", name: "O'Brien's ledger", attributes: {}, parts: [] },
      { entity: "el-2", profile: "archimate@2", type: "business-object", name: LONG, attributes: {}, parts: [] },
      { entity: "el-3", profile: "archimate@2", type: "artifact", name: "Settlements", attributes: {}, parts: [] },
      { entity: "el-4", profile: "archimate@2", type: "business-object", name: "Balance", attributes: {}, parts: [] },
    ],
    relations: [{ relation: "cx-1", profile: "archimate@2", type: "flow", name: "settles", attributes: {}, ends: [{ role: "source", entity: "el-1" }, { role: "target", entity: "el-3" }] }],
    views: [
      { view: "v-1", name: "First", kind: "diagram", nodes: [{ occurrence: "v-1/n0", entity: "el-1" }, { occurrence: "v-1/n1", entity: "el-2" }], edges: [] },
      { view: "v-2", name: "Second", kind: "diagram", nodes: [{ occurrence: "v-2/n0", entity: "el-1" }], edges: [] },
    ],
    metadata: [entry("entity/el-2", "entity", { taggedValues: [{ key: "zeta", value: "z" }, { key: "alpha", value: "a" }] }, TAGS)],
  };
}

const written = (result: XmiWriteResult): string => {
  if (result.status !== "ok") throw new Error(JSON.stringify(result.diagnostics));
  return dec.decode(result.bytes);
};
const base = (): string => written(writeXmi(model(), { carrier: true }));
/** V1's OEF side: the same opt-in carrier over the synthetic exchange model (3 elements, 2 relationships). */
const oefBase = (): string => {
  const projected: OefProjectionResult = projectOef(syntheticOefXml());
  if (projected.status !== "ok") throw new Error(JSON.stringify(projected.diagnostics));
  const result: OefWriteResult = writeOefProjection(projected, { carrier: true });
  if (result.status !== "ok") throw new Error(JSON.stringify(result.diagnostics));
  return dec.decode(result.bytes);
};
const lines = (text: string, status: string): string[] => text.split("\n").filter((one) => one.startsWith(`${status} `));
const counts = (text: string): string => text.split("\n").find((one) => one.startsWith("present=")) ?? "";
const flip = (text: string, at: number): string => `${text.slice(0, at)}${text[at] === "a" ? "b" : "a"}${text.slice(at + 1)}`;
const after = (text: string, needle: string): number => text.indexOf(needle) + needle.length;
const verify = (text: string) => sparxVerifyAgainst(enc.encode(text));

it("V1 verifies an untouched XMI export statelessly: every record present, exit 0", () => {
  const result = verify(base());
  expect(result.exitCode).toBe(0);
  expect(counts(result.text)).toBe("present=5 missing=0 extra=0 hash-mismatch=0");
  expect(lines(result.text, "present")).toHaveLength(5);
  expect(result.text).toContain("carrier ");
  expect(result.text).toContain("notCovered metadata.provenance");
});

it("V1 keeps the apostrophe, the over-long name and the two-diagram element as one record each", () => {
  const text = base(), guid = /xmi:id="([^"]+)" name="O'Brien's ledger"/.exec(text)?.[1] ?? "", result = verify(text);
  expect(guid).not.toBe("");
  expect(text.split(`subject="${guid}"`).length - 1).toBe(2);
  expect(lines(result.text, "present").filter((one) => one.includes("O'Brien's ledger"))).toHaveLength(1);
  expect(lines(result.text, "present").filter((one) => one.includes(LONG))).toHaveLength(1);
  expect(lines(result.text, "present").filter((one) => one.startsWith("present connector "))).toHaveLength(1);
});

it("V1 drops the writer-forced stereotype and sorts the facet before hashing, on both sides", () => {
  const text = base();
  expect(text).toContain('stereotype="ArchiMate_BusinessObject"');
  expect(text.indexOf('name="zeta"')).toBeLessThan(text.indexOf('name="alpha"'));
  expect(verify(text).exitCode).toBe(0);
});

it("V2 reads a scripted rename as exactly one hash-mismatch, exit 1", () => {
  const result = verify(base().replaceAll('name="Settlements"', 'name="Settlements renamed"'));
  expect(result.exitCode).toBe(1);
  expect(counts(result.text)).toBe("present=4 missing=0 extra=0 hash-mismatch=1");
  expect(lines(result.text, "hash-mismatch")[0]).toContain("Settlements renamed");
});

it("V2 reads a scripted deletion as exactly one missing, exit 1", () => {
  const text = base().replace(/<packagedElement[^>]*name="Balance"\/>/, "").replace(/<element [^>]*name="Balance"[^>]*>.*?<\/element>/, "");
  const result = verify(text);
  expect(result.exitCode).toBe(1);
  expect(counts(result.text)).toBe("present=4 missing=1 extra=0 hash-mismatch=0");
  expect(lines(result.text, "missing")[0]).toContain("Balance");
});

it("V2 reads a scripted addition as exactly one extra under its positional key, exit 1", () => {
  const added = '<packagedElement xmi:type="uml:Class" xmi:id="GUID-EXTRA" name="Gamma"/>';
  const sheet = '<element xmi:idref="GUID-EXTRA" name="Gamma"><properties stereotype="ArchiMate_BusinessObject"/></element>';
  const text = base()
    .replace('<packagedElement xmi:type="uml:Artifact"', `${added}<packagedElement xmi:type="uml:Artifact"`)
    .replace(/<element [^>]*name="engram-carrier"/, (hit) => `${sheet}${hit}`);
  const result = verify(text);
  expect(result.exitCode).toBe(1);
  expect(counts(result.text)).toBe("present=5 missing=0 extra=1 hash-mismatch=0");
  expect(lines(result.text, "extra")[0]).toBe("extra element model/packagedElement/6 Gamma");
});

it("V3 reads a carrier-stripped file as carrier-missing, exit 2", () => {
  const text = base().replace(/<packagedElement[^>]*name="engram-carrier"\/>/, "").replace(/<element [^>]*name="engram-carrier"[^>]*>.*?<\/element>/, "");
  const result = verify(text);
  expect(result.exitCode).toBe(2);
  expect(result.text.startsWith("carrier-missing")).toBe(true);
  expect(result.text).not.toContain("present=");
});

it("V3 reads one altered hex char in a carrier tag as hash-mismatch, never present", () => {
  const text = base(), result = verify(flip(text, after(text, 'name="engram_hash" value="')));
  expect(result.exitCode).toBe(1);
  expect(counts(result.text)).toBe("present=4 missing=0 extra=0 hash-mismatch=1");
  expect(lines(result.text, "hash-mismatch")).toHaveLength(1);
});

it("V3 reads one altered hex char in the header digest as carrier-unverified, exit 2", () => {
  const text = base(), result = verify(flip(text, after(text, "engram-carrier/0.1 ")));
  expect(result.exitCode).toBe(2);
  expect(result.text.startsWith("carrier-unverified")).toBe(true);
  expect(result.text).not.toContain("present=");
});

it("V3 reads one altered payload byte as carrier-unverified, never present", () => {
  const text = base(), body = text.indexOf("&#10;", text.indexOf("engram-carrier/0.1 ")) + 6, result = verify(flip(text, body));
  expect(result.exitCode).toBe(2);
  expect(result.text.startsWith("carrier-unverified")).toBe(true);
  expect(result.text).not.toContain("present=");
});

it("V1 verifies an untouched OEF export statelessly: every record present, exit 0", () => {
  const result = verify(oefBase());
  expect(result.exitCode).toBe(0);
  expect(counts(result.text)).toBe("present=5 missing=0 extra=0 hash-mismatch=0");
  expect(result.text).toContain("carrier ");
});

it("V2 reads OEF's planted doubled carrier tags as one collapsed pair, exit 0", () => {
  const text = oefBase(), tag = /<property key="engram_id" value="[^"]+"\/>/.exec(text)?.[0] ?? "";
  const doubled = text.replace(tag, tag + tag);
  expect(doubled).not.toBe(text);
  const result = verify(doubled);
  expect(result.exitCode).toBe(0);
  expect(counts(result.text)).toBe("present=5 missing=0 extra=0 hash-mismatch=0");
});

it("V3 reads an altered OEF carrier header as carrier-unverified, exit 2", () => {
  const text = oefBase(), result = verify(flip(text, after(text, "engram-carrier/0.1 ")));
  expect(result.exitCode).toBe(2);
  expect(result.text.startsWith("carrier-unverified")).toBe(true);
  expect(result.text).not.toContain("present=");
});

it("V3 reads an OEF document whose identifiers clash as a refused read, exit 2", () => {
  const text = oefBase(), ids = [...text.matchAll(/<element identifier="([^"]+)"/g)].map((hit) => hit[1]!);
  const clash = text.replace(`identifier="${ids[1]}"`, `identifier="${ids[0]}"`);
  expect(clash).not.toBe(text);
  const result = verify(clash);
  expect(result.exitCode).toBe(2);
  expect(result.text.startsWith("refused")).toBe(true);
  expect(result.text).toContain("codec-input-invalid");
  expect(result.text).not.toContain("present=");
});
