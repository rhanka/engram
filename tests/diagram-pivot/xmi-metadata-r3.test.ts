// A-M3 round 3 — the ISO 8601 rule of NOTE-metadata-hover-r2 §1 applies to every
// four-digit year, including 0000-0099, which a Date.UTC-based calendar check
// silently remaps into the twentieth century and demotes to taggedValues.
import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder();

const BYTES = enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="M" name="Root"><packagedElement xmi:type="uml:Class" xmi:id="C1" name="Pay"/></uml:Model>` +
  `<xmi:Extension extender="ea"><elements><element xmi:idref="C1">` +
  `<properties stereotype="ArchiMate_ApplicationComponent" created="0087-01-02" modified="0099-12-31T23:59:59Z"/>` +
  `</element></elements></xmi:Extension></xmi:XMI>`,
);

describe("Sparx XMI metadata dates (A-M3 round 3)", () => {
  it("r3_ accepts valid ISO dates in years 0000-0099 instead of remapping them", () => {
    const result = projectXmiArchi(admitXmi(BYTES));
    if (result.status !== "ok") throw new Error(`projection refused: ${JSON.stringify(result.diagnostics)}`);
    expect(result.metadata[0]?.fields).toEqual({
      stereotype: "ArchiMate_ApplicationComponent",
      created: "0087-01-02",
      modified: "0099-12-31T23:59:59Z",
    });
    expect(result.metadata[0]?.fields.taggedValues).toBeUndefined();
  });
});
