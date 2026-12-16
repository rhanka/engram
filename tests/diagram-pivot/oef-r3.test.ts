// RED r3 (review round 3, final): one failing test per open BLOCKING and
// MAJOR finding, reproducing the reviewer's exact witnesses before any fix.
import { describe, expect, it } from "vitest";
import { admitOef } from "../../src/diagram-pivot/oef/oef-admit.js";
import {
  OEF_INVENTORY,
  OEF_INVENTORY_FORMAT,
  OEF_INVENTORY_PINS,
  inventoryDigestOf,
  inventoryStanding,
} from "../../src/diagram-pivot/oef/oef-inventory.js";
import type { OefInventoryPins } from "../../src/diagram-pivot/oef/oef-inventory.js";
import { openDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";

const NS = "http://www.opengroup.org/xsd/archimate/3.0/";
const XSI = "http://www.w3.org/2001/XMLSchema-instance";
const EXT = "urn:sparx:ext:sheet";
const ENC = new TextEncoder();
const doc = (body: string): string =>
  `<model xmlns="${NS}" xmlns:xsi="${XSI}" xmlns:ext="${EXT}" identifier="m1" version="1">${body}</model>`;
const admit = (body: string) => admitOef(ENC.encode(doc(body)));
const admitRaw = (xml: string) => admitOef(ENC.encode(xml));
const pathsOf = (r: { status: string; diagnostics?: readonly { path?: string }[] }) =>
  r.status === "refused" ? (r.diagnostics ?? []).map((d) => d.path ?? "") : [];

describe("oef review round 3 (r3_)", () => {
  it("r3_enforces required attributes and contextual constraints from the frozen inventory", () => {
    const bareRel = admit(`<relationship xsi:type="Serving"/>`);
    expect(bareRel.status).toBe("refused");
    expect(pathsOf(bareRel)).toEqual(expect.arrayContaining([
      "relationship/@identifier", "relationship/@source", "relationship/@target",
    ]));
    expect(admitRaw(`<model xmlns="${NS}" xmlns:xsi="${XSI}"/>`).status).toBe("refused");
    expect(admit(`<element identifier="e1"/>`).status).toBe("refused");
    expect(admit(`<element xsi:type="BusinessActor"/>`).status).toBe("refused");
    expect(admit(`<relationship identifier="r1" source="e1" target="e2"/>`).status).toBe("refused");
    expect(admit(`<diagram/>`).status).toBe("refused");
    expect(admit(`<diagram identifier="d1"><node identifier="o1"/></diagram>`).status).toBe("refused");
    expect(admit(`<diagram identifier="d1"><connection identifier="c1"/></diagram>`).status).toBe("refused");
    expect(admit(`<diagram identifier="d1"><node identifier="o1" elementRef="e1"><bounds x="1" y="2"/></node></diagram>`).status).toBe("refused");
    expect(admit(`<diagram identifier="d1"><connection identifier="c1" relationshipRef="r1" source="o1" target="o2"><bendpoint x="5"/></connection></diagram>`).status).toBe("refused");
    expect(admit(`<propertyDefinitions><propertyDefinition identifier="p1"/></propertyDefinitions>`).status).toBe("refused");
    expect(admit(`<relationship identifier="r1" xsi:type="Serving" source="e1" target="e2" accessType="Read"/>`).status).toBe("refused");
    expect(admit(`<element identifier="e1" xsi:type="BusinessActor" xml:lang="fr"/>`).status).toBe("refused");
    expect(admit(`<element identifier="e1" xsi:type="BusinessActor"><properties><property key="owner" propertyDefinitionRef="missing" value="v"/></properties></element>`).status).toBe("refused");
    const entry = OEF_INVENTORY.find((one) => one.id === "oef-model-version")!;
    expect(inventoryDigestOf([{ ...entry, required: true }])).not.toBe(inventoryDigestOf([entry]));
  });

  it("r3_resolves unprefixed xsi:type QNames against the effective default namespace", () => {
    const foreignDefault = admitRaw(`<model xmlns="${NS}" xmlns:xsi="${XSI}" identifier="m1"><o:element xmlns:o="${NS}" xmlns="urn:foreign" identifier="e1" xsi:type="BusinessActor"/></model>`);
    expect(foreignDefault.status).toBe("refused");
    expect(pathsOf(foreignDefault)).toContain("element/@xsi:type");
    const noDefault = admitRaw(`<o:model xmlns:o="${NS}" xmlns:xsi="${XSI}" identifier="m1"><o:element identifier="e1" xsi:type="BusinessActor"/></o:model>`);
    expect(noDefault.status).toBe("refused");
    const undeclaredDefault = admitRaw(`<model xmlns="${NS}" xmlns:xsi="${XSI}" identifier="m1"><o:element xmlns:o="${NS}" xmlns="" identifier="e1" xsi:type="BusinessActor"/></model>`);
    expect(undeclaredDefault.status).toBe("refused");
    const foreignRel = admitRaw(`<model xmlns="${NS}" xmlns:xsi="${XSI}" identifier="m1"><o:relationship xmlns:o="${NS}" xmlns="urn:foreign" identifier="r1" xsi:type="Serving" source="e1" target="e2"/></model>`);
    expect(foreignRel.status).toBe("refused");
    const prefixedOk = admitRaw(`<model xmlns="${NS}" xmlns:xsi="${XSI}" identifier="m1"><o:element xmlns:o="${NS}" xmlns="urn:foreign" identifier="e1" xsi:type="o:BusinessActor"/></model>`);
    expect(prefixedOk.status).toBe("ok");
  });

  it("r3_preserves xml:lang on property inline and inherited values without silent loss", () => {
    const inline = admit(`<element identifier="e1" xsi:type="BusinessActor"><properties><property key="owner" xml:lang="fr" value="v"/><property key="owner" xml:lang="fr" value="w"/><property key="owner" xml:lang="en" value="x"/></properties></element>`);
    expect(inline.status).toBe("ok");
    if (inline.status !== "ok") return;
    expect(inline.seen).toContain("oef-lang");
    const rows = inline.observations.filter((one) => one.entry === "oef-property");
    expect(rows.map((one) => [one.text, one.lang, one.seq])).toEqual([["v", "fr", 0], ["w", "fr", 1], ["x", "en", 0]]);
    const nested = admit(`<element identifier="e1" xsi:type="BusinessActor"><properties><property key="owner" xml:lang="fr"><value>a</value><value xml:lang="en">b</value></property></properties></element>`);
    expect(nested.status).toBe("ok");
    if (nested.status !== "ok") return;
    const nestedRows = nested.observations.filter((one) => one.entry === "oef-property");
    expect(nestedRows.map((one) => [one.text, one.lang])).toEqual([["a", "fr"], ["b", "en"]]);
  });

  it("r3_copies the complete effective root namespace map when sealing extensions and preserves descendant overrides", () => {
    const xml = `<model xmlns="${NS}" xmlns:xsi="${XSI}" xmlns:ext="${EXT}" xmlns:v="urn:v1" identifier="m1"><element identifier="e1" xsi:type="BusinessActor"><ext:item>v:Thing<ext:child xmlns:v="urn:v2">v:Other</ext:child></ext:item><ext:item xmlns:v="urn:root">v:Root</ext:item></element></model>`;
    const admitted = admitRaw(xml);
    expect(admitted.status).toBe("ok");
    if (admitted.status !== "ok") return;
    const opened = openDocumentExtensions(admitted.extensions);
    expect(opened.status).toBe("ok");
    if (opened.status !== "ok") return;
    const first = readXml(opened.extensions[0]!.bytes);
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    const attr = (el: { attributes: readonly { name: string; value: string }[] }, name: string) =>
      el.attributes.find((one) => one.name === name)?.value;
    expect([attr(first.root, "xmlns"), attr(first.root, "xmlns:v"), attr(first.root, "xmlns:ext"), attr(first.root, "xmlns:xsi")]).toEqual([NS, "urn:v1", EXT, XSI]);
    const child = first.root.children.find((one) => typeof one !== "string")!;
    expect(attr(child, "xmlns:v")).toBe("urn:v2");
    const second = readXml(opened.extensions[1]!.bytes);
    expect(second.status).toBe("ok");
    if (second.status === "ok") expect(attr(second.root, "xmlns:v")).toBe("urn:root");
  });

  it("r3_refuses a bare reconciliation digest without independently recorded algorithm evidence", () => {
    const measuredValue = "9f".repeat(32);
    const measured: OefInventoryPins = { ...OEF_INVENTORY_PINS, schemaDigest: { algorithm: "sha256", value: measuredValue } };
    const baseRecord = (pins: Record<string, unknown>) => ({
      format: OEF_INVENTORY_FORMAT, pins, schemaConstructs: OEF_INVENTORY.length, inventory: OEF_INVENTORY.length, missing: 0, extra: 0, outcome: "pass",
    });
    const bare = inventoryStanding(measured, baseRecord({ namespace: measured.namespace, schemaVersion: measured.schemaVersion, schemaDigest: measuredValue, inventoryDigest: measured.inventoryDigest }));
    expect(bare.status).toBe("draft");
    if (bare.status === "draft") expect(bare.faults).toContain("pins:reconciliation");
    const missingAlgObj = inventoryStanding(measured, baseRecord({ namespace: measured.namespace, schemaVersion: measured.schemaVersion, schemaDigest: { value: measuredValue }, inventoryDigest: measured.inventoryDigest }));
    expect(missingAlgObj.status).toBe("draft");
    const explicitBare = inventoryStanding(measured, baseRecord({ namespace: measured.namespace, schemaVersion: measured.schemaVersion, algorithm: "sha256", schemaDigest: measuredValue, inventoryDigest: measured.inventoryDigest }));
    expect(explicitBare.status).toBe("frozen");
    const conflict = inventoryStanding(measured, baseRecord({ namespace: measured.namespace, schemaVersion: measured.schemaVersion, algorithm: "md5", schemaDigest: { algorithm: "sha256", value: measuredValue }, inventoryDigest: measured.inventoryDigest }));
    expect(conflict.status).toBe("draft");
  });
});
