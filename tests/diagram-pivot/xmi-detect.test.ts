import { describe, expect, it } from "vitest";
import { READ_BOUNDS } from "../../src/diagram-pivot/bounds.js";
import { detectXmi } from "../../src/diagram-pivot/xmi/xmi-detect.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const OLD_XMI = "http://schema.omg.org/spec/XMI/2.1";
const OLD_UML = "http://www.omg.org/spec/UML/20131001";
const encoder = new TextEncoder();

function document(xmi: string, uml: string, version = ""): Uint8Array {
  return encoder.encode(`<x:XMI xmlns:x="${xmi}" xmlns:u="${uml}" ${version}><u:Model/></x:XMI>`);
}

const outOfScope = {
  status: "refused",
  diagnostics: [{ code: "graph-codec-out-of-scope" }],
};

describe("Sparx XMI detection", () => {
  it("accepts XMI 2.5.1 over UML 2.5.1 by namespace URI", () => {
    expect(detectXmi(document(XMI, UML, 'x:version="2.5.1"')).status).toBe("ok");
    expect(detectXmi(document(XMI, UML)).status).toBe("ok");
  });

  it.each([
    ["older XMI 2.1", document(OLD_XMI, UML, 'x:version="2.1"')],
    ["unpinned UML namespace", document(XMI, OLD_UML)],
    ["mixed UML namespaces", encoder.encode(`<XMI xmlns="${XMI}" xmlns:u="${UML}" xmlns:old="${OLD_UML}"><u:Model/><old:Model/></XMI>`)],
    ["unpinned XMI namespace", document("http://www.omg.org/spec/XMI/20990101", UML)],
    ["contradictory XMI version attribute", document(XMI, UML, 'x:version="2.1"')],
    ["UML declaration without a UML element", encoder.encode(`<XMI xmlns="${XMI}" xmlns:u="${UML}"/>`)],
    ["rebound UML prefix", encoder.encode(`<XMI xmlns="${XMI}" xmlns:u="${UML}"><u:Model xmlns:u="${OLD_UML}"/></XMI>`)],
    ["unrelated root carrying both namespaces", encoder.encode(`<other xmlns:x="${XMI}" xmlns:u="${UML}"><u:Model/></other>`)],
  ] as const)("refuses %s", (_name, bytes) => {
    expect(detectXmi(bytes)).toMatchObject(outOfScope);
  });

  it.each([
    ["empty input", ""],
    ["non-XML input", "not XML"],
    ["truncated XML", `<x:XMI xmlns:x="${XMI}" xmlns:u="${UML}"><u:Model/>`],
  ])("refuses %s without throwing", (_name, source) => {
    expect(detectXmi(encoder.encode(source))).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-read-malformed" }],
    });
  });

  it("refuses oversized input without throwing", () => {
    const bytes = new Uint8Array(READ_BOUNDS.file.bytes + 1);
    expect(detectXmi(bytes)).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-read-too-large", path: "file.bytes" }],
    });
  });
});
