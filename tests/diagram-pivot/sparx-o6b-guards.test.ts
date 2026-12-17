import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { admitOef } from "../../src/diagram-pivot/oef/oef-admit.js";
import * as admission from "../../src/diagram-pivot/oef/oef-admit.js";
import { projectOef } from "../../src/diagram-pivot/oef/oef-map.js";
import { readModelFacts } from "../../src/diagram-pivot/oef/oef-map-document.js";
import { writeOefProjection } from "../../src/diagram-pivot/oef/oef-write.js";
import type { CodecDiagnostic } from "../../src/diagram-pivot/port.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";

const xml = readFileSync(new URL("./fixtures/oef/sparx-o6b-foreign.oef", import.meta.url), "utf8");
const changed = (from: string, to: string) => Buffer.from(xml.replace(from, to));
function refused(result: unknown, path: string, code = "codec-input-invalid") {
  expect(result).toMatchObject({ status: "refused", diagnostics: [{ kind: "refused", code, path }] });
}

it.each([
  ["view", "Diagram", "Element"], ["node", "Element", "Diagram"], ["connection", "Relationship", "Element"],
])("sparx-o6b-type requires a declared OEF type on %s", (name, value, other) => {
  const attr = `xsi:type="${value}"`;
  for (const replacement of ["", `xsi:type="${other}"`, `xsi:type=":${value}"`, `xmlns:t="urn:foreign" xsi:type="t:${value}"`]) {
    refused(admitOef(changed(attr, replacement)), `${name}/@xsi:type`);
  }
});

it.each([
  ["view", "identifier", "v1"], ["node", "x", "12"], ["node", "y", "24"], ["node", "w", "120"], ["node", "h", "56"],
  ["fillColor", "r", "255"], ["fillColor", "g", "0"], ["fillColor", "b", "16"],
  ["lineColor", "r", "1"], ["lineColor", "g", "2"], ["lineColor", "b", "3"],
])("sparx-o6b-required %s/@%s cannot be omitted", (name, attr, value) => {
  refused(admitOef(changed(` ${attr}="${value}"`, "")), `${name}/@${attr}`);
});

it.each([
  ['r="255"', 'r="256"', "fillColor/@r"], ['g="2"', 'g="-1"', "lineColor/@g"],
  ['b="3"', 'b="1.5"', "lineColor/@b"], ['w="120"', 'w="-5"', "node/@w"],
  ['h="56"', 'h="-1"', "node/@h"], ['x="12"', 'x="1e2"', "node/@x"],
  ['y="24"', 'y="9007199254740993"', "node/@y"],
  ["<style>", "<style><lineColor r=\"1\" g=\"2\" b=\"3\"/>", "style/lineColor"],
  ["<views>", "<views/><views>", "model/views"],
])("sparx-o6b-invalid %s changed to %s", (from, to, path) => {
  refused(admitOef(changed(from, to)), path);
});

it.each([
  ["<views>", '<diagram identifier="d"/><views>', "diagram"],
  ["<diagrams>", '<diagrams><diagram identifier="d"/>', "diagram"],
  ["<views>", "<views><node/>", "node"],
  ["</view>", '<bounds x="0" y="0" width="10" height="10"/></view>', "bounds"],
  ["</view>", '<ext:note xmlns:ext="urn:foreign"/></view>', "ext:note"],
  ["<organizations>", "<organizations><label/>", "label"],
  ["<style>", '<style fillColor="#000">', "style/@fillColor"],
  ["<style>", "<style><color/>", "color"],
  ["<style>", "<style><label/>", "label"],
  ['y="24"/>', 'y="24"><bounds/></node>', "bounds"],
  ["<item>", '<item xmlns:t="urn:foreign" t:identifierRef="a">', "item/@t:identifierRef"],
  ["<item>", '<item xsi:schemaLocation="x"/> <item>', "item/@xsi:schemaLocation"],
  ["xsi:schemaLocation", "schemaLocation", "model/@schemaLocation"],
  ["<views>", "<views><view/>", "view"],
])("sparx-o6b-context %s rejects %s", (from, to, path) => {
  refused(admitOef(changed(from, to)), path, "graph-codec-out-of-scope");
});

it.each([
  ['node identifier="n" elementRef="a"', 'x="12"', "node/@x"],
  ['node identifier="n" elementRef="a"', 'xsi:type="Element"', "node/@xsi:type"],
  ['connection identifier="c" relationshipRef="r" source="n" target="n"', 'xsi:type="Relationship"', "connection/@xsi:type"],
])("sparx-o6b-legacy %s rejects %s", (node, attr, path) => {
  const legacy = xml.slice(0, xml.indexOf("<views>")) + `<diagram identifier="d"><${node} ${attr}/></diagram></model>`;
  refused(admitOef(Buffer.from(legacy)), path, "graph-codec-out-of-scope");
});

it("sparx-o6b-folders skip subjects without IDs and resolve only explicit references", () => {
  // Admission requires IDs, so exercise the mapper's optional-ID contract directly.
  const read = readXml(Buffer.from(`<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/">
    <organizations><item><label xml:lang="en">ALPHA</label><label>BETA</label><item identifierRef="a"/></item></organizations>
  </model>`));
  if (read.status !== "ok") throw new Error("expected model XML");
  const anonymousKey = vi.fn(() => "anonymous");
  const subjects = [{ get key() { return anonymousKey(); } }, { id: "a", key: "element-a" }];
  const diagnostics: CodecDiagnostic[] = [];
  const { model, languages } = readModelFacts(read.root, "m", subjects, new Map(), new Map(), diagnostics, true, undefined);
  expect(diagnostics).toStrictEqual([]);
  expect(model.organizations).toStrictEqual([{
    labels: [{ text: "ALPHA", lang: "en" }, { text: "BETA" }], items: [{ reference: "element-a", labels: [], items: [] }],
  }]);
  expect(languages).toBe(1);
  expect(anonymousKey).toHaveBeenCalledTimes(0);
});

it("sparx-o6b-reference refuses unresolved organization targets on import and export", () => {
  const initial = sealSparxState({ codec: "oef", version: "0.1.0", baselines: [], bindings: [] });
  if (initial.status !== "ok") throw new Error("expected empty state");
  const state = initial.state;
  refused(projectOef(changed('identifierRef="a"', 'identifierRef="gone"'), { state }), "item/@identifierRef", "codec-occurrence-unresolved");
  const projection = projectOef(Buffer.from(xml), { state });
  if (projection.status !== "ok") throw new Error("expected projection");
  const model = { ...projection.model, organizations: [{ reference: "gone", labels: [], items: [] }] };
  refused(writeOefProjection(projection, { model }), "item/@identifierRef");
  const style = projection.styles[0]!;
  refused(writeOefProjection(projection, { styles: [style, { ...style, colors: [] }] }), `styles[${style.view}][${style.occurrence}]`);
});

it("sparx-o6b-expanded keeps attribute names, reference types and cardinalities closed", () => {
  refused(admitOef(changed('identifier="v1"', 'identifier=" "')), "view/@identifier");
  refused(admitOef(changed("xsi:schemaLocation", 'xmlns:bad="urn:foreign" bad:schemaLocation')), "model/@bad:schemaLocation", "graph-codec-out-of-scope");
  refused(admitOef(changed('xsi:type="Access"', 'xsi:type="Serving"')), "relationship/@accessType");
  refused(admitOef(changed("<item>", "<item>GAMMA")), "item");
  refused(admitOef(changed("<item>", '<item><bad:x xmlns:bad="urn:bad"/>')), "bad:x", "graph-codec-out-of-scope");
  refused(admitOef(changed("<views>", "<views><diagrams/>")), "views/diagrams");
  refused(admitOef(changed('xsi:type="Diagram"', 'xsi:type="Invented"')), "view/@xsi:type");
});

// Fault injection at the admission boundary. A consistent file cannot make the
// reader disagree with itself, but a mapper regression can lose one admitted fact.
it.each(["oef-view", "oef-node-x", "oef-style", "oef-documentation", "oef-property", "oef-lang"])(
  "sparx-o6b-accounting refuses a projection missing an admitted %s fact", entry => {
    const input = changed("<label>", '<label xml:lang="fr">');
    const admitted = admitOef(input);
    if (admitted.status !== "ok") throw new Error("expected admission");
    const fact = admitted.observations.find(o => o.entry === entry)!;
    expect(fact.entry).toBe(entry);
    const spy = vi.spyOn(admission, "admitOef").mockReturnValueOnce({ ...admitted, observations: [...admitted.observations, fact] });
    try { refused(projectOef(input), "model"); }
    finally { spy.mockRestore(); }
  },
);
