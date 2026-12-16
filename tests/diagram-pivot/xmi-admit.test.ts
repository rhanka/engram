import { describe, expect, it } from "vitest";
import { canonicalBytes, sha256Hex } from "../../src/ontology-guardian/canonical.js";
import { CODEC_STATE_FORMAT } from "../../src/diagram-pivot/codes.js";
import { deriveSourceId, type SparxDuplicate } from "../../src/diagram-pivot/sparx-ids.js";
import { openDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder();

function wrap(modelBody: string, extBody = ""): Uint8Array {
  return enc.encode(
    `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
    `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
    `<uml:Model xmi:type="uml:Model" xmi:id="M1" name="Root">${modelBody}</uml:Model>${extBody}</xmi:XMI>`,
  );
}

describe("Sparx XMI closed admission (M2)", () => {
  it("refuses an internal model duplicate identifier with all locations (D1)", () => {
    const bytes = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="DUP-1" name="A"/>` +
      `<packagedElement xmi:type="uml:Class" xmi:id="DUP-1" name="B"/>`,
    );
    const res = admitXmi(bytes);
    expect(res.status).toBe("refused");
    if (res.status !== "refused") return;
    const dup = res.diagnostics.find((d) => d.code === "codec-duplicate-id") as SparxDuplicate | undefined;
    expect(dup).toBeDefined();
    expect(dup?.locations).toEqual([{ part: "model", position: 1 }, { part: "model", position: 2 }]);
  });

  it("refuses two equal derived identifiers through D1–D6 (Erratum r2.1 E1)", () => {
    const derivedId = deriveSourceId("xmi-2.5.1", ["uml:Class", "Login"]);
    const bytes = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="${derivedId}" name="Login"/>` +
      `<packagedElement xmi:type="uml:Class" xmi:id="${derivedId}" name="Login"/>`,
    );
    const res = admitXmi(bytes, {
      derivedIds: { "model:1": ["uml:Class", "Login"], "model:2": ["uml:Class", "Login"] },
    });
    expect(res.status).toBe("refused");
    if (res.status !== "refused") return;
    const dup = res.diagnostics.find((d) => d.code === "codec-duplicate-id") as SparxDuplicate | undefined;
    expect(dup?.locations).toEqual([{ part: "model", position: 1 }, { part: "model", position: 2 }]);
  });

  it("binds the exactly-one cross-part duplicate as one pivot item (D2)", () => {
    const bytes = wrap(
      `<packagedElement xmi:type="uml:Association" xmi:id="CONN-1" name="flows"/>`,
      `<xmi:Extension extender="ea"><connectors><connector xmi:idref="CONN-1" name="flows"/></connectors></xmi:Extension>`,
    );
    const res = admitXmi(bytes);
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.bound).toContainEqual({
      sourceId: "CONN-1",
      pivotKey: expect.any(String),
      part: "d2-cross-part",
      locations: [{ part: "model", position: 1 }, { part: "extension", position: 0 }],
    });
    expect(openDocumentExtensions(res.holder).status).toBe("ok");
  });

  it("refuses an extension-only duplicate (D3) and multi-match duplicates (D4, D6)", () => {
    const d3 = admitXmi(wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="C1" name="One"/>`,
      `<xmi:Extension extender="ea"><elements><element xmi:idref="EXT-DUP"/><element xmi:idref="EXT-DUP"/></elements></xmi:Extension>`,
    ));
    expect(d3.status).toBe("refused");
    if (d3.status === "refused") {
      const dup = d3.diagnostics.find((d) => d.code === "codec-duplicate-id") as SparxDuplicate | undefined;
      expect(dup?.locations).toEqual([{ part: "extension", position: 0 }, { part: "extension", position: 1 }]);
    }
    const d4 = admitXmi(wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="AMB-1" name="One"/>`,
      `<xmi:Extension extender="ea"><elements><element xmi:idref="AMB-1"/><element xmi:idref="AMB-1"/></elements></xmi:Extension>`,
    ));
    expect(d4.status).toBe("refused");
    if (d4.status === "refused") {
      const dup = d4.diagnostics.find((d) => d.code === "codec-duplicate-id") as SparxDuplicate | undefined;
      expect(dup?.locations).toEqual([{ part: "model", position: 1 }, { part: "extension", position: 0 }, { part: "extension", position: 1 }]);
    }
    const d6 = admitXmi(wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="B-1"/><packagedElement xmi:type="uml:Class" xmi:id="B-1"/>`,
      `<xmi:Extension extender="ea"><elements><element xmi:idref="B-1"/><element xmi:idref="B-1"/></elements></xmi:Extension>`,
    ));
    expect(d6.status).toBe("refused");
    if (d6.status === "refused") {
      const dup = d6.diagnostics.find((d) => d.code === "codec-duplicate-id") as SparxDuplicate | undefined;
      expect(dup?.locations).toHaveLength(4);
    }
  });

  it("keeps a single extension-only identifier unbound in SH3 holder (D5) and admits repeated diagram placements", () => {
    const bytes = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="C1" name="App"/>`,
      `<xmi:Extension extender="ea"><diagrams><diagram xmi:id="DIAG-1" name="View"><elements>` +
      `<element subject="C1" geometry="Left=10;Top=10;Right=60;Bottom=40;"/>` +
      `<element subject="C1" geometry="Left=90;Top=10;Right=140;Bottom=40;"/>` +
      `</elements></diagram></diagrams></xmi:Extension>`,
    );
    const res = admitXmi(bytes);
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.unbound.some((v) => v.row === "D5" && v.locations[0]?.part === "extension")).toBe(true);
    expect(openDocumentExtensions(res.holder).status).toBe("ok");
  });

  it("refuses constructs outside the admitted subset and refuses extension payloads in state", () => {
    const outsideCases = [
      wrap(`<packagedElement xmi:type="uml:StateMachine" xmi:id="SM1" name="SM"/>`),
      wrap(`<packagedElement xmi:type="uml:Class" xmi:id="C1" rogueAttr="x"/>`),
      wrap(`<unknownChild/>`),
      enc.encode(`<xmi:XMI xmlns:xmi="http://schema.omg.org/spec/XMI/2.1" xmlns:uml="${UML}"><uml:Model xmi:id="M1"/></xmi:XMI>`),
    ];
    for (const bad of outsideCases) {
      const res = admitXmi(bad);
      expect(res.status).toBe("refused");
      if (res.status === "refused") expect(res.diagnostics.some((d) => d.code === "graph-codec-out-of-scope")).toBe(true);
    }
    const payload = canonicalBytes({ format: CODEC_STATE_FORMAT, bindings: [], baselines: [], keys: [], recordBindings: {}, extensionPayloads: { e: "aa" } });
    const badState = { codec: "xmi", version: "0.1.0", payload, digest: sha256Hex(payload) };
    const withExtState = admitXmi(wrap(`<packagedElement xmi:type="uml:Class" xmi:id="C1"/>`), { state: badState });
    expect(withExtState.status).toBe("refused");
  });
});
