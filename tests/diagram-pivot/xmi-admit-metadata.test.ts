import { describe, expect, it } from "vitest";
import { openDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";
import { resolveSparxIds, type CodecState } from "../../src/diagram-pivot/sparx-ids.js";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { XMI_EXTRACTION_POINTS, XMI_METADATA_ROWS } from "../../src/diagram-pivot/xmi/xmi-inventory.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder();

function wrap(modelBody: string, extBody: string): Uint8Array {
  return enc.encode(
    `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
    `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
    `<uml:Model xmi:type="uml:Model" xmi:id="M1" name="Root">${modelBody}</uml:Model>${extBody}</xmi:XMI>`,
  );
}

function emptyState(): CodecState {
  const res = resolveSparxIds({ expect: { codec: "xmi", version: "0.1.0" }, presented: [] });
  if (res.status !== "ok") throw new Error("failed to create empty state");
  return res.state;
}

describe("Sparx XMI metadata amendment A-M2", () => {
  it("freezes every E3 metadata row across entity, relation, and view and names extraction points", () => {
    const required = [
      "notes", "alias", "stereotype", "status", "lifecycle", "keywords",
      "definition-typed-property", "untyped-property", "document", "constraint",
      "extension-identifiers", "unknown-metadata",
    ];
    for (const id of required) {
      const row = XMI_METADATA_ROWS.find((r) => r.id === id);
      expect(row, id).toBeDefined();
      expect(row?.subjects).toEqual(["entity", "relation", "view"]);
    }
    expect(XMI_EXTRACTION_POINTS.some((p) => p.element === "element" && p.attribute === "xmi:idref")).toBe(true);
    expect(XMI_EXTRACTION_POINTS.some((p) => p.element === "element" && p.attribute === "subject")).toBe(true);
    expect(XMI_EXTRACTION_POINTS.some((p) => p.element === "tag" && p.attribute === "modelElement")).toBe(true);
  });

  it("admits all E3 metadata constructs across element, relation alias, view status, and view tags", () => {
    const bytes = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="E1" name="Actor"/>` +
      `<packagedElement xmi:type="uml:Association" xmi:id="R1" name="Uses"/>`,
      `<xmi:Extension extender="ea">` +
      `<elements><element xmi:idref="E1"><properties alias="BizActor" stereotype="BusinessActor" status="active" version="1.0" phase="alpha" author="bob" created="2026-01-01" modified="2026-01-02" keywords="biz,actor"/><notes xml:lang="fr">Acteur</notes><notes xml:lang="en">Actor</notes><tags><tag xmi:id="T1" name="cost" value="10" definitionRef="def:cost" valueKind="number" xml:lang="en" modelElement="E1"/><tag xmi:id="T2" name="rawTag" value="free"/></tags><documents><document title="Guide" reference="https://example.org/guide"/></documents><constraints><constraint kind="requirement" text="Unique name"/></constraints></element></elements>` +
      `<connectors><connector xmi:idref="R1"><source xmi:idref="E1"/><target xmi:idref="E1"/><properties alias="usesAlias" status="custom-status"/><notes xml:lang="en">Rel note</notes><tags><tag xmi:id="T3" name="weight" value="1" definitionRef="def:w" valueKind="int"/></tags></connector></connectors>` +
      `<diagrams><diagram xmi:id="V1" name="View"><properties alias="MainAlias" status="approved"/><notes xml:lang="en">View note</notes><tags><tag xmi:id="T4" name="layer" value="app" definitionRef="def:layer" valueKind="enum"/></tags><elements><element subject="E1" geometry="Left=0;Top=0;Right=50;Bottom=30;"/></elements></diagram></diagrams>` +
      `</xmi:Extension>`,
    );
    expect(admitXmi(bytes).status).toBe("ok");
  });

  it("refuses unknown metadata fields and strict-mode unmapped tagged keys by name", () => {
    const unknownAttr = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="E1"/>`,
      `<xmi:Extension extender="ea"><elements><element xmi:idref="E1"><properties mysteryField="nope"/></element></elements></xmi:Extension>`,
    );
    const res1 = admitXmi(unknownAttr);
    expect(res1.status).toBe("refused");
    if (res1.status === "refused") expect(res1.diagnostics.some((d) => d.code === "codec-metadata-unknown-field")).toBe(true);

    const strictTag = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="E1"/>`,
      `<xmi:Extension extender="ea"><elements><element xmi:idref="E1"><tags><tag xmi:id="T1" name="rogueKey" value="v"/></tags></element></elements></xmi:Extension>`,
    );
    const res2 = admitXmi(strictTag, { strict: true, mappedTagKeys: ["owner"] });
    expect(res2.status).toBe("refused");
    if (res2.status === "refused") {
      expect(res2.diagnostics.some((d) => d.code === "codec-metadata-tagged-unmapped" && d.message.includes("rogueKey"))).toBe(true);
    }
  });

  it("substitutes bound non-GUID identifiers before SH3 pinning and refuses opaque payloads", () => {
    const srcId = "elem::42/alpha";
    const bytes = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="${srcId}" name="Alpha"/>`,
      `<xmi:Extension extender="ea"><elements><element xmi:idref="${srcId}"><tags><tag xmi:id="tag-1" name="owner" value="ops" modelElement="${srcId}"/></tags></element></elements><diagrams><diagram xmi:id="diag-1"><elements><element subject="${srcId}" geometry="Left=1;Top=2;Right=3;Bottom=4;"/></elements></diagram></diagrams></xmi:Extension>`,
    );
    const bindings = [
      { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "ea", sourceId: srcId, pivotKey: "entity/ent-1" },
      { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "ea", sourceId: "tag-1", pivotKey: "tag/t-1" },
      { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "ea", sourceId: "diag-1", pivotKey: "view/v-1" },
    ];
    const ok = admitXmi(bytes, { bindings, state: emptyState() });
    expect(ok.status).toBe("ok");
    if (ok.status === "ok") {
      const opened = openDocumentExtensions(ok.holder);
      expect(opened.status).toBe("ok");
      if (opened.status === "ok") {
        const text = new TextDecoder().decode(opened.extensions[0]!.bytes);
        expect(text).toContain("entity/ent-1");
        expect(text).not.toContain(srcId);
      }
    }
    const opaqueMissing = admitXmi(bytes, { bindings: bindings.slice(1) });
    expect(opaqueMissing.status).toBe("refused");
    if (opaqueMissing.status === "refused") {
      expect(opaqueMissing.diagnostics.some((d) => d.code === "codec-metadata-binding-opaque")).toBe(true);
    }
    const opaqueRaw = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="${srcId}" name="Alpha"/>`,
      `<xmi:Extension extender="ea"><opaque id="${srcId}"/></xmi:Extension>`,
    );
    const resRaw = admitXmi(opaqueRaw);
    expect(resRaw.status).toBe("refused");
    if (resRaw.status === "refused") expect(resRaw.diagnostics.some((d) => d.code === "codec-metadata-binding-opaque")).toBe(true);

    const twoExt = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="shared-id" name="Shared"/>`,
      `<xmi:Extension extender="ea"><diagrams><diagram xmi:id="d1"><elements><element subject="shared-id"/></elements></diagram></diagrams></xmi:Extension>` +
      `<xmi:Extension extender="custom"><diagrams><diagram xmi:id="d2"><elements><element subject="shared-id"/></elements></diagram></diagrams></xmi:Extension>`,
    );
    const twoExtRes = admitXmi(twoExt, {
      bindings: [
        { dialect: "xmi-2.5.1", tool: "SparxEA", extender: "ea", sourceId: "shared-id", pivotKey: "entity/s1" },
        { dialect: "xmi-2.5.1", tool: "SparxEA", extender: "ea", sourceId: "d1", pivotKey: "view/d1" },
        { dialect: "xmi-2.5.1", tool: "SparxEA", extender: "custom", sourceId: "shared-id", pivotKey: "entity/s2" },
        { dialect: "xmi-2.5.1", tool: "SparxEA", extender: "custom", sourceId: "d2", pivotKey: "view/d2" },
      ],
    });
    expect(twoExtRes.status).toBe("ok");
  });
});
