// D6 synthetic exports and hand-planted changes. No EA round trip is assumed.
import { describe, expect, it } from "vitest";
import { PIVOT_FORMAT, type PivotDocument } from "../../src/diagram-pivot/contract-fields.js";
import { oefDiagramRefs, oefElementRefs, oefModelRefs, oefNodeRefs, oefPivotKeyOf, oefRelationshipRefs } from "../../src/diagram-pivot/oef/oef-props.js";
import { writeOef } from "../../src/diagram-pivot/oef/oef-write.js";
import { writeXmi } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import { verifySparxFile } from "../../src/diagram-pivot/sparx-verify-file.js";

const profile = "archimate@2", prov = { origin: "manual" } as const;
const LONG = `A name far longer than any tag value EA prints ${"x".repeat(300)}`;
const note = "Owner's note";
const fingerprint = digestOfPreimage("D6");

// Derived keys let OEF write the same records as XMI without an external binding store.
function element(type: string, name: string, rank = 0) {
  const entity = oefPivotKeyOf("element", oefElementRefs(type, rank));
  return { entity, profile, type, name, attributes: {}, parts: [] };
}
const ledger = element("application-component", "O'Brien's ledger");
const tagged = element("business-object", LONG);
const target = element("artifact", "Settlements");
const sourceRefs = oefElementRefs(ledger.type, 0);
const relation = oefPivotKeyOf("relationship", oefRelationshipRefs("flow", sourceRefs, oefElementRefs(target.type, 0), 0));
const model: PivotDocument = {
  format: PIVOT_FORMAT, profiles: [{ id: profile, pin: profile }],
  source: { documentId: oefPivotKeyOf("model", oefModelRefs()), entry: fingerprint, fingerprint, revision: "1", references: [] },
  digests: { document: fingerprint, projection: {} },
  elements: [ledger, tagged, target, element("business-object", "Balance", 1)],
  relations: [{ relation, profile, type: "flow", name: "settles", attributes: {},
    ends: [{ role: "source", entity: ledger.entity }, { role: "target", entity: target.entity }] }],
  views: ["Application", "Business"].map(kind => {
    const refs = oefDiagramRefs(kind, 0);
    const occurrence = oefPivotKeyOf("node", oefNodeRefs(refs, sourceRefs, 0));
    return { view: oefPivotKeyOf("diagram", refs), name: kind, kind, nodes: [{ occurrence, entity: ledger.entity }], edges: [] };
  }),
  metadata: [{
    subject: `entity/${tagged.entity}`, kind: "entity",
    fields: { description: [{ text: note }], taggedValues: [{ key: "zeta", value: "z" }, { key: "alpha", value: "a" }] },
    provenance: { "description#,0": prov, "taggedValues#zeta,,0": prov, "taggedValues#alpha,,0": prov },
  }],
};

const verify = (xml: string) => verifySparxFile(new TextEncoder().encode(xml));
function flip(xml: string, marker: string) {
  const start = xml.indexOf(marker);
  expect(start).toBeGreaterThan(-1);
  const at = start + marker.length;
  return xml.slice(0, at) + (xml[at] === "a" ? "b" : "a") + xml.slice(at + 1);
}
function integrity(xml: string, status: string) {
  const report = verify(xml);
  expect(report).toMatchObject({ status, exitCode: 2, lines: [] });
  expect(report.text).toMatch(new RegExp(`^${status}\\n`));
  expect(report.text).not.toContain("present=");
  return report.text;
}

describe.each(["XMI", "OEF"])("D6 %s", format => {
  const xmi = format === "XMI";
  const written = xmi ? writeXmi({ profile, elements: model.elements, relations: model.relations, views: model.views, metadata: model.metadata }, { carrier: true })
    : writeOef(model, { carrier: true });
  if (written.status !== "ok") throw new Error(JSON.stringify(written.diagnostics));
  const xml = new TextDecoder().decode(written.bytes);
  const key = xmi ? "name" : "key";
  const remove = (name: string) => xmi
    ? xml.replace(new RegExp(`<packagedElement[^>]*name="${name}"/>`), "").replace(new RegExp(`<element [^>]*name="${name}"[^>]*>.*?</element>`, "s"), "")
    : xml.replace(new RegExp(`<element [^>]*><name>${name}</name>.*?</element>`, "s"), "");

  it("V1 reads unsorted tags without a stereotype facet and one record for both diagrams", () => {
    if (xmi) expect(xml).toContain('stereotype="ArchiMate_BusinessObject"');
    expect(xml.indexOf(`${key}="zeta"`)).toBeGreaterThan(-1);
    expect(xml.indexOf(`${key}="zeta"`)).toBeLessThan(xml.indexOf(`${key}="alpha"`));
    const id = (xmi ? /xmi:id="([^"]+)" name="O'Brien's ledger"/ : /<element identifier="([^"]+)"[^>]*><name>O'Brien's ledger/).exec(xml)![1];
    expect(xml.split(`${xmi ? "subject" : "elementRef"}="${id}"`)).toHaveLength(3);
    const report = verify(xml);
    expect(report.exitCode).toBe(0);
    expect(report.text).toContain("present=5 missing=0 extra=0 hash-mismatch=0\ncarrier ");
    expect(report.text).toContain("notCovered metadata.provenance");
    expect(report.lines.filter(row => row.status === "present")).toHaveLength(5);
    for (const name of [ledger.name, LONG]) expect(report.lines.filter(row => row.name === name)).toHaveLength(1);
    expect(report.lines.filter(row => row.kind === "connector")).toHaveLength(1);
  });

  const added = xmi ? xml.replace('<packagedElement xmi:type="uml:Artifact"', '<packagedElement xmi:type="uml:Class" xmi:id="GUID-EXTRA" name="Gamma"/>$&')
    .replace(/<element [^>]*name="engram-carrier"/, '<element xmi:idref="GUID-EXTRA" name="Gamma"><properties stereotype="ArchiMate_BusinessObject"/></element>$&')
    : xml.replace("</elements>", '<element identifier="added" xsi:type="Node"><name>Gamma</name></element></elements>');
  it.each([
    ["V2 rename", xml.replaceAll("Settlements", "Changed"), "hash-mismatch", "Changed"],
    ["V2 deletion", remove("Balance"), "missing", "Balance"],
    ["V2 addition", added, "extra", "Gamma"],
    ["V2 planted SQL escape (R3-1)", xml.replace(note, "Owner''s note"), "hash-mismatch", LONG],
    ["V3 altered tag", flip(xml, `${key}="engram_hash" value="`), "hash-mismatch", ledger.name],
  ] as const)("%s yields one changed row", (_, changed, status, name) => {
    const report = verify(changed);
    expect(report.exitCode, report.text).toBe(1);
    expect(report.lines.filter(row => row.status !== "present")).toMatchObject([{ status, name }]);
    expect(report.counts).toEqual({
      present: status === "extra" ? 5 : 4, missing: 0, extra: 0, "hash-mismatch": 0, [status]: 1,
    });
    if (status === "extra" && xmi) expect(report.text).toContain("extra element model/packagedElement/6 Gamma");
  });

  it("V2 collapses a planted duplicate carrier tag", () => {
    const doubled = xml.replace(/<(?:property|tag) (?:key|name)="engram_id" value="[^"]+"\/>/, "$&$&");
    expect(doubled).not.toBe(xml);
    expect(verify(doubled)).toMatchObject({ exitCode: 0, counts: { present: 5 } });
  });

  it("V3 reports a stripped carrier even with reserved tags left behind", () => {
    const stripped = remove("engram-carrier");
    expect(stripped).toContain("engram_id");
    integrity(stripped, "carrier-missing");
  });

  it("V3 rejects a damaged carrier header or payload", () => {
    integrity(flip(xml, "engram-carrier/0.1 "), "carrier-unverified");
    const header = /engram-carrier\/0\.1 [0-9a-f]{64}(?:&#10;|\s+)(?=[A-Za-z0-9_-])/.exec(xml);
    expect(header).not.toBeNull();
    integrity(flip(xml, header![0]), "carrier-unverified");
  });

  it("V3 refuses unreadable content without row verdicts", () => {
    if (xmi) {
      integrity(xml.replace("</uml:Model>", "<unknown/></uml:Model>"), "refused");
    } else {
      const ids = [...xml.matchAll(/<element identifier="([^"]+)"/g)].map(hit => hit[1]!);
      expect(integrity(xml.replace(`identifier="${ids[1]}"`, `identifier="${ids[0]}"`), "refused")).toContain("codec-input-invalid");
    }
  });
});
